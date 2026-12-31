// W1-D2: the small shared pieces the load-game uses everywhere, ported
// from cm0304.exe 4.1.5 and compared with it call by call
// (tools/game-oracle/w1d_load.py, src/test/game-w1d.test.js):
//   * arrays of pointers (index, clear with or without destroying the
//     elements and freeing the buffer) and singly linked lists;
//   * dates (SI_SHORT_DATE: +4 u16 day of the year from 0, +6 u16 year;
//     SI_DATE adds +8 u8);
//   * RANDOM: two Mersenne twisters seeded from the saved seeds;
//   * MESSAGE: a growing memory stream (the DATA_STREAM interface);
//   * property tables (look-ups by key through the owner's vftable).
//
// Every port takes (R, ecx, ...stack arguments) as in game-rt.js. Calls to
// functions owned by other legs go through R.call / R.vcall and throw
// Unported until those are registered.
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const { Unported } = node ? require('./game-rt.js') : root.CMGameRt;

  const u32 = v => v >>> 0;
  const i32 = v => v | 0;
  const i16 = v => (v << 16) >> 16;
  const i8 = v => (v << 24) >> 24;

  // 00981500: the error log (formats a message and appends it to the log
  // file); not ported. Every caller here reaches it only on a bad index or
  // a failed allocation, which the load never has.
  function errorLog(where) { throw new Unported(where + ': error log 00981500 not ported'); }

  // -- arrays ---------------------------------------------------------------------
  // element i of a pointer array (+4 buffer, count at +8), the index and the
  // count in the given signed width: 009c9640 (8), 004a30b0 (16), 0079e100 (32)
  function getAt(R, a, i, w) {
    const m = R.m;
    let k, n;
    if (w === 8) { k = i8(i); n = m.i8(a + 8); } else if (w === 16) { k = i16(i); n = m.i16(a + 8); } else { k = i32(i); n = m.i32(a + 8); }
    if (k < 0 || k >= n) errorLog('get ' + w);
    return m.u32(u32(m.u32(a + 4) + 4 * k));
  }
  // 00985740: the address of element i (16-bit), or a static dummy
  function addrAt(R, a, i) {
    const m = R.m;
    const k = i16(i);
    if (k < 0 || k >= m.i16(a + 8)) errorLog('00985740');
    return u32(m.u32(a + 4) + 4 * k);
  }
  const COUNT = {
    8: [(m, a) => m.i8(a + 8), (m, a) => m.w8(a + 8, 0)],
    16: [(m, a) => m.i16(a + 8), (m, a) => m.w16(a + 8, 0)],
    32: [(m, a) => m.i32(a + 8), (m, a) => m.w32(a + 8, 0)],
  };
  // clear a pointer array: destroy each element through the array's vf
  // +0x28 (given the slot's address) and zero the slot; free the buffer;
  // count 0. 004336e0 / 00758100 (8-bit count), 005d2f30 (16), 005e4330 (32)
  function clear(R, a, destroy, freeBuf, w) {
    const m = R.m;
    const [cnt, zero] = COUNT[w];
    if (m.u32(a + 4) !== 0) {
      if ((destroy & 0xff) !== 0) {
        const E = R.sp, old = R.regs, g = Object.assign({}, old, { ebx: 0, esi: u32(a) });
        save(R, E - 4, 'ebx'); save(R, E - 8, 'esi'); save(R, E - 0xc, 'edi');
        if (cnt(m, a) > 0) save(R, E - 0x10, 'ebp');
        R.sp = u32(E - 0x18);
        try {
          for (let i = 0; i < cnt(m, a); i++) {
            const slot = u32(m.u32(a + 4) + 4 * i);
            m.w32(u32(E - 0x14), slot);
            R.regs = Object.assign({}, g, { edi: i, ebp: 4 * i });
            R.vcall(a, 0x28, slot);
            m.w32(u32(m.u32(a + 4) + 4 * i), 0);
          }
        } finally { R.sp = E; R.regs = old; }
      }
      if ((freeBuf & 0xff) !== 0) {
        const b = m.u32(a + 4);
        if (b !== 0) { R.free(b); m.w32(a + 4, 0); }
      }
    }
    zero(m, a);
  }
  // the same plus the capacity at +0xc: 005989e0 (16-bit), 005e43a0 (32-bit)
  function clearAll(R, a, destroy, freeBuf, w) {
    // ebx, esi and the two flags pushed for the call of clear
    const E = R.sp, old = R.regs;
    save(R, E - 4, 'ebx'); save(R, E - 8, 'esi');
    R.m.w32(u32(E - 0xc), freeBuf); R.m.w32(u32(E - 0x10), destroy);
    R.m.w32(u32(E - 0x14), w === 16 ? 0x005989f3 : 0x005e43b3);
    R.sp = u32(E - 0x14); R.regs = Object.assign({}, old, { ebx: u32(freeBuf), esi: u32(a) });
    try { clear(R, a, destroy, freeBuf, w); } finally { R.sp = E; R.regs = old; }
    if ((freeBuf & 0xff) !== 0) { if (w === 16) R.m.w16(a + 0xc, 0); else R.m.w32(a + 0xc, 0); }
  }
  // arrays of plain values, same arguments as clear (nothing to destroy,
  // the first is unused): free the buffer, count 0, capacity 0 when freeing:
  // 006c5910 (8-bit count, no capacity), 006dcc10 (16, none),
  // 004045d0 (16, 16), 0047b200 (32, 32)
  function reset(R, a, freeBuf, w, cap) {
    const m = R.m;
    // the registers saved: messages copy such dead bytes
    if (cap) save(R, R.sp - 4, 'esi'); else { save(R, R.sp - 4, 'ebx'); save(R, R.sp - 8, 'esi'); }
    if ((freeBuf & 0xff) !== 0) {
      const b = m.u32(a + 4);
      if (b !== 0) { R.free(b); m.w32(a + 4, 0); }
    }
    COUNT[w][1](m, a);
    if (cap && (freeBuf & 0xff) !== 0) { if (cap === 16) m.w16(a + 0xc, 0); else m.w32(a + 0xc, 0); }
  }
  // a singly linked list (+0 u16, +4 head, +8, +0xc; node: +0 item, +4
  // next): free every node and its item. 007e9370 frees the item as it is;
  // 007b0af0 first runs the item's destructor 00461420 (when there is one).
  function freeList(R, l, dtor) {
    const m = R.m;
    while (m.u32(l + 4) !== 0) {
      const nd = m.u32(l + 4);
      const next = m.u32(nd + 4);
      const it = m.u32(nd);
      if (dtor) {
        if (it !== 0) { R.call(dtor, it); R.free(it); }
      } else R.free(it);
      R.free(nd);
      m.w32(l + 4, next);
    }
    m.w16(l, 0); m.w32(l + 4, 0); m.w32(l + 8, 0); m.w32(l + 0xc, 0);
  }
  // 007caf60: two zero words
  function zero2(R, a) { R.m.w32(a, 0); R.m.w32(a + 4, 0); return a; }

  // -- dates -----------------------------------------------------------------------
  const MONTH_START = 0x00d44270, MONTH_START_LEAP = 0x00d44288;      // u16 [12]: first day of each month
  const TEB = 0x0efe0000;                  // fs:[0], mapped by some runs only
  const SCRATCH = 0x00eecc88;              // 009761a0's static result date, guard bit at +8
  // Leaf frames (W1-DS, as game-stream.js): the date ports write the
  // pushes the original leaves in the dead stack (arguments, return
  // addresses, saved registers whose values R.regs, the register shadow,
  // gives), taking R.sp at entry as the original's entry esp. Only bytes
  // below the entry esp are written. 00806a10 later copies one of these
  // bytes into each period entry (docs/game-heap.md 37).
  function reg(R, r) {
    const v = R.regs ? R.regs[r] : undefined;
    return v === undefined || v === null ? null : u32(v);
  }
  function withRegs(R, v, f) {
    const old = R.regs;
    R.regs = Object.assign({}, old, v);
    try { return f(); } finally { R.regs = old; }
  }
  function save(R, a, r) { const v = reg(R, r); if (v !== null) R.m.w32(u32(a), v); }
  function callAt(R, sp, ret, f) {
    const s = R.sp;
    sp = u32(sp);
    R.m.w32(sp, ret);
    R.sp = sp;
    try { return f(); } finally { R.sp = s; }
  }

  // 00975bd0: leap year (the low 16 bits of the year)
  function leap(y) {
    y &= 0xffff;
    if (y & 1) return 0;
    if (y & 3) return 0;
    if (y % 100 !== 0) return 1;
    return y % 400 !== 0 ? 0 : 1;
  }
  // its frame at entry esp L: esi saved (the caller's) when the year is a
  // multiple of 4 (the division by 100)
  function leapAt(R, L, y) {
    if ((y & 3) === 0) save(R, L - 4, 'esi');
    return leap(y);
  }
  // 009770e0: days in month (month in the low byte, signed; 11 is December).
  // Frame: pushes the year, calls 00975bd0 (the caller's esi passes through)
  function monthDays(R, month, year) {
    const m = R.m, Z = R.sp;
    m.w32(u32(Z - 4), year);
    m.w32(u32(Z - 8), 0x009770ea);
    const k = i8(month);
    const lp = leapAt(R, Z - 8, year);
    const t = lp ? MONTH_START_LEAP : MONTH_START;
    if (k === 11) return u32((lp ? 0x16d : 0x16c) - m.u16(t + 0x16));
    return u32(m.u16(u32(t + 2 * k + 2)) - m.u16(u32(t + 2 * k)));
  }
  // 009773e0: set from day of month (from 1), month (0-11), year and, when
  // not 0, a weekday to move to (00976090 / 009762d0).
  // Frame: saves ebx, ebp, esi, edi; then esi = day, ebp = year, edi = d,
  // ebx = month (when the day is at least 1); pushes year and month for
  // 009770e0 (once more when the day is past the month's end: then si, the
  // low half of esi, becomes the month's length), the year for 00975bd0,
  // and the call of 00976090 and the pushed shift for 009762d0.
  function setDate(R, d, day, month, year, wday) {
    const m = R.m, X = R.sp;
    save(R, X - 4, 'ebx'); save(R, X - 8, 'ebp'); save(R, X - 0xc, 'esi'); save(R, X - 0x10, 'edi');
    let esi = u32(day);
    let si = day & 0xffff;
    const regs = { ebp: u32(year), edi: u32(d) };
    if (i16(si) < 1) { si = 1; esi = 1; } else {
      regs.ebx = u32(month);
      const md = ret => {
        m.w32(u32(X - 0x14), year); m.w32(u32(X - 0x18), month);
        return callAt(R, X - 0x1c, ret, () => withRegs(R, Object.assign({ esi }, regs), () => monthDays(R, month, year)));
      };
      const n = i8(md(0x00977406));
      if (i16(si) > n) {
        si = i8(md(0x00977419)) & 0xffff;
        esi = u32((esi & 0xffff0000) | si);
      }
    }
    let mo = i8(month);
    if (mo < 0 || mo > 11) mo = 0;
    m.w32(u32(X - 0x14), year);
    m.w16(d + 6, year & 0xffff);
    m.w32(u32(X - 0x18), 0x00977439);
    const lp = withRegs(R, { esi }, () => leapAt(R, X - 0x18, year));
    const t = lp ? MONTH_START_LEAP : MONTH_START;
    m.w16(d + 4, (m.u16(t + 2 * mo) + si) & 0xffff);
    const wd = wday & 0xffff;
    if (wd !== 0) {
      const rg = Object.assign({ esi }, regs, { ebx: null });
      const cur = callAt(R, X - 0x14, 0x00977477, () => withRegs(R, rg, () => R.call(0x00976090, d))) & 0xffff;
      if (cur !== wd) {
        let x = i8((cur & 0xff) - (wd & 0xff));
        if (x < 0) { if (x < -3) x += 7; } else if (x > 3) x -= 7;
        // the pushed edx: its high half is what 00976090 left (not known)
        m.w16(u32(X - 0x14), x & 0xffff);
        const p = callAt(R, X - 0x18, 0x0097749a, () => withRegs(R, rg, () => R.call(0x009762d0, d, x & 0xffff)));
        m.w16(d + 6, m.u16(p + 6));
        m.w16(d + 4, m.u16(p + 4));
      }
    }
  }
  // 00995770: SI_DATE: +8 = the season part of a 600+ code, then 009773e0
  // (esi, edi saved and restored around the division; pushes wday, year,
  // month, day and calls 009773e0)
  function setSeasonDate(R, d, code, day, month, year, wday) {
    const m = R.m, X = R.sp;
    const c = i16(code);
    let b = 0;
    if (c >= 600) {
      save(R, X - 4, 'esi'); save(R, X - 8, 'edi');
      const q = Math.trunc(c / 100), r = c % 100;
      b = i8(((q - 6) & 0xff) << 2) + Math.trunc(r / 15) + 1;
    }
    m.w8(d + 8, b & 0xff);
    m.w32(u32(X - 4), wday); m.w32(u32(X - 8), year); m.w32(u32(X - 0xc), month); m.w32(u32(X - 0x10), day);
    callAt(R, X - 0x14, 0x009957cb, () => setDate(R, d, day, month, year, wday));
  }
  // 009757f0: SI_SHORT_DATE read (vf4): day and year
  function readShortDate(R, d, s) {
    R.call(0x009741b0, s, u32(d + 4));
    R.call(0x009741e0, s, u32(d + 6));
    return 1;
  }
  // 009957d0: SI_DATE = SI_SHORT_DATE (+8 cleared)
  function assignDate(R, d, src) {
    const m = R.m;
    m.w16(d + 4, m.u16(src + 4));
    m.w16(d + 6, m.u16(src + 6));
    m.w8(d + 8, 0);
    return d;
  }
  // 00a40140 atexit: the exe's own table when it has one (00a405ca), else
  // msvcr71 _onexit; both are stand-ins that keep nothing (gamevm.py)
  function atexit(R) { R.m.u32(0x00f94ea8); return 0; }
  // 009761a0: this date plus n days, into the static result date
  function addDays(R, d, n) {
    const m = R.m, X = R.sp;
    save(R, X - 4, 'esi');
    if ((m.u8(SCRATCH + 8) & 1) === 0) {
      m.w32(u32(X - 8), 0x00ab28b0); m.w32(u32(X - 0xc), 0x009761e1);
      m.w32(SCRATCH + 8, m.u32(SCRATCH + 8) | 1);
      m.w32(SCRATCH, 0x00ab53bc);
      m.w16(SCRATCH + 6, 0x76c);
      m.w16(SCRATCH + 4, 0);
      atexit(R);
    }
    const k = i16(n);
    if (k < 0) {
      m.w16(SCRATCH + 6, m.u16(d + 6));
      m.w16(SCRATCH + 4, m.u16(d + 4));
      m.w32(u32(X - 8), u32(-n));
      const p = callAt(R, X - 0xc, 0x00976210, () => withRegs(R, { esi: d }, () => R.call(0x009762d0, SCRATCH, u32(-n))));
      m.w16(SCRATCH + 6, m.u16(p + 6));
      m.w16(SCRATCH + 4, m.u16(p + 4));
      return SCRATCH;
    }
    save(R, X - 8, 'ebp'); save(R, X - 0xc, 'edi');
    let y = m.u16(d + 6);
    let day = (m.u16(d + 4) + n) & 0xffff;
    for (;;) {
      if (leap(y)) {
        if (i16(day) <= 0x16d) break;
        day = (day + 0xfe92) & 0xffff;
      } else {
        if (i16(day) <= 0x16c) break;
        day = (day + 0xfe93) & 0xffff;
      }
      y = (y + 1) & 0xffff;
    }
    m.w16(SCRATCH + 6, y);
    m.w16(SCRATCH + 4, day);
    return SCRATCH;
  }
  // 00995c20: SI_DATE plus n days, into *out (keeps +8). Its frame: an
  // exception record, two dates it does not use (this date's day and year at
  // X-0x20, an empty one at X-0x18), ebx and esi saved
  function addDaysTo(R, d, out, n) {
    const m = R.m, X = R.sp, w = (o, v) => m.w32(u32(X - o), v);
    w(4, 1); w(8, 0x00a8ba00);
    if (m.segments && m.segments.some(g => g.base === TEB)) w(0xc, m.u32(TEB));
    w(0x20, 0x00ab53bc); m.w16(u32(X - 0x1c), m.u16(d + 4)); m.w16(u32(X - 0x1a), m.u16(d + 6));
    w(0x18, 0x00add61c); m.w16(u32(X - 0x14), 0); m.w16(u32(X - 0x12), 0x76c); m.w8(u32(X - 0x10), 0);
    save(R, X - 0x24, 'ebx'); save(R, X - 0x28, 'esi');
    w(0x2c, n);
    const p = callAt(R, X - 0x30, 0x00995c89, () => withRegs(R, { esi: d }, () => addDays(R, d, n)));
    m.w16(out + 6, m.u16(p + 6));
    m.w8(out + 8, m.u8(d + 8));
    m.w16(out + 4, m.u16(p + 4));
    m.w32(out, 0x00add61c);
    return out;
  }

  // -- RANDOM ----------------------------------------------------------------------
  // a twister: mt[624] at +0, its index at +0x9c0
  // 00982670: regenerate the 624 words (the index is set to 625)
  function twist(R, t) {
    const m = R.m;
    const at = i => u32(t + 4 * i);
    const step = (a, b, far) => u32((((((a ^ b) & 0x7ffffffe) ^ a) >>> 1) ^ (-(b & 1) & 0x9908b0df) ^ far));
    for (let k = 0; k < 227; k++) m.w32(at(k), step(m.u32(at(k)), m.u32(at(k + 1)), m.u32(at(k + 397))));
    for (let k = 227; k < 623; k++) m.w32(at(k), step(m.u32(at(k)), m.u32(at(k + 1)), m.u32(at(k - 227))));
    m.w32(at(623), step(m.u32(at(623)), m.u32(t), m.u32(at(396))));
    m.w32(t + 0x9c0, 0x271);
  }
  // 009827c0: seed
  function seed(R, t, s) {
    const m = R.m;
    m.w32(t, s);
    for (let i = 1; i < 0x270; i++) {
      const p = m.u32(u32(t + 4 * (i - 1)));
      m.w32(u32(t + 4 * i), u32(Math.imul(p ^ (p >>> 30), 0x6c078965) + i));
    }
    m.w32(t + 0x9c0, 0);
    twist(R, t);
  }
  // 00982810: RANDOM::set_seeds: keep both seeds (reduced modulo the
  // limit at 00d44428), seed the twister at +4 with the second as given
  function setSeeds(R, r, a, b) {
    const m = R.m;
    a = u32(a); b = u32(b);
    const lim = m.u32(0x00d44428);
    m.w32(r + 0x9cc, a < lim ? a : a % lim);
    const lim2 = m.u32(0x00d44428);
    m.w32(r + 0x9d0, b < lim2 ? b : b % lim2);
    seed(R, u32(r + 4), b);
  }

  // -- MESSAGE (memory stream) ----------------------------------------------------
  // +0 vftable, +4 byte order (1), +8 u8, +0xc second vftable, +0x10 start
  // offset, +0x14 buffer, +0x18 capacity, +0x1c position, +0x20 length
  const VT_MSG = 0x00c462b8, VT_MSG2 = 0x00c462a8;
  // 0097f4b0: construct with a reserved start of n bytes
  function msgConstruct(R, s, n) {
    const m = R.m;
    m.w8(s + 8, 0);
    m.w32(s + 0xc, 0x00ab534c);
    const cap = u32(n + 0x400);
    m.w32(s, VT_MSG); m.w32(s + 0xc, VT_MSG2);
    m.w32(s + 0x20, 0); m.w32(s + 0x1c, 0); m.w32(s + 0x18, cap);
    const p = R.malloc(cap);
    m.w32(s + 0x14, p);
    if (p === 0) errorLog('0097f4b0');
    m.w32(s + 0x10, n);
    m.w32(s + 4, 1);                     // 00983b80
    return s;
  }
  // 00981f20: the 11-byte-header kind
  function msgConstruct11(R, s) {
    msgConstruct(R, s, 0xb);
    R.m.w32(s, 0x00c46558); R.m.w32(s + 0xc, 0x00c46548);
    return s;
  }
  // What the three leave in their frames below the entry esp E (later code
  // copies stack bytes it never wrote); only for a caller that keeps the
  // original's registers and made the call at its place (below its own frame).
  function framed(R, f) {
    if (R.regs && R.placed) f(R.m, R.sp, (a, v) => R.m.w32(u32(a), v));
  }
  function msgFrame(R, s, n, E, esi) {
    const m = R.m, w = (a, v) => m.w32(u32(a), v);
    w(E - 4, 1); w(E - 8, 0x00a8a5b3); w(E - 0x10, s);
    save(R, E - 0x14, 'ebx'); save(R, E - 0x18, 'ebp');
    if (esi === undefined) save(R, E - 0x1c, 'esi'); else w(E - 0x1c, esi);
    save(R, E - 0x20, 'edi');
    w(E - 0x28, 0x0097f513); w(E - 0x24, 0x0097f54e);
  }
  // 0097f180: destructor
  function msgDestruct(R, s) {
    const m = R.m;
    m.w32(s, VT_MSG); m.w32(s + 0xc, VT_MSG2);
    const p = m.u32(s + 0x14);
    if (p !== 0) R.free(p);
    m.w32(s + 0x14, 0);
    m.w32(s + 0xc, 0x00ab534c); m.w32(s, 0x00ab535c);
  }
  // 0097f1f0: make room for n bytes after the start (grows by 0x400)
  function msgReserve(R, s, n) {
    const m = R.m;
    n = i32(n);
    if (n <= i32(m.u32(s + 0x18) - m.u32(s + 0x10))) return;
    do {
      const cap = u32(m.u32(s + 0x18) + 0x400);
      const p = R.realloc(m.u32(s + 0x14), cap);
      m.w32(s + 0x14, p);
      if (p === 0) errorLog('0097f1f0');
      m.w32(s + 0x18, cap);
    } while (n > i32(m.u32(s + 0x18) - m.u32(s + 0x10)));
  }
  // 0097f3d0: write n bytes (vf7); *got = n
  function msgWrite(R, s, src, n, got) {
    const m = R.m;
    msgReserve(R, s, u32(m.u32(s + 0x1c) + n));
    const dst = u32(m.u32(s + 0x14) + m.u32(s + 0x10) + m.u32(s + 0x1c));
    m.copy(dst, src, n);
    m.w32(s + 0x1c, u32(m.u32(s + 0x1c) + n));
    m.w32(got, n);
    if (m.i32(s + 0x1c) > m.i32(s + 0x20)) m.w32(s + 0x20, m.u32(s + 0x1c));
    return 1;
  }

  // the dead stack 0097f3d0 leaves, entered at R.sp: the four registers it
  // saves, the size it asks 0097f1f0 for, the return address and the ebx
  // saved there. A later message built on the same stack keeps the byte at
  // its +0x1d unset, and 0074b440 writes it out. Only for callers that keep
  // the registers and the stack pointer (R.regs).
  function writeLeft(R, s, n) {
    if (!R.regs) return;
    const m = R.m, E = R.sp;
    ['ebx', 'ebp', 'esi', 'edi'].forEach((k, i) => {
      const v = R.regs[k];
      if (v !== undefined && v !== null) m.w32(u32(E - 4 - 4 * i), v);
    });
    m.w32(u32(E - 0x14), u32(m.u32(s + 0x1c) + n));
    m.w32(u32(E - 0x18), 0x0097f3e5);
    m.w32(u32(E - 0x1c), s);
  }

  // -- property tables ------------------------------------------------------------
  // 009824d0: the registry's value for a key byte (vf +0x24 of the object
  // at 00eee4fc: entered 8 below, with the key pushed), 0 without one
  function regValue(R, key) {
    const m = R.m, o = m.u32(0x00eee4fc), X = R.sp;
    if (o === 0) return 0;
    key &= 0xff;
    m.w32(u32(X - 4), key); m.w32(u32(X - 8), 0x009824e5);
    R.sp = u32(X - 8);
    try { return R.vcall(o, 0x24, key); } finally { R.sp = X; }
  }
  // 00983190: this+8's vf +0x34 (this, 0)
  function ownerCall(R, a) {
    const m = R.m, X = R.sp;
    m.w32(u32(X - 4), 0); m.w32(u32(X - 8), a);
    return callAt(R, X - 0xc, 0x0098319d, () => R.vcall(m.u32(a + 8), 0x34, a, 0));
  }
  // 009857f0: the value (+4) of the entry whose key is k, or 0; the entries
  // are reached through the array at +4 (vf +0x20 by index), count at +0xc.
  // ebx (the count), ebp (k), esi (i) and edi (the array) saved
  function findValue(R, t, k) {
    const m = R.m, X = R.sp;
    const n = m.i16(t + 0xc);
    const arr = u32(t + 4);
    ['ebx', 'ebp', 'esi', 'edi'].forEach((r, i) => save(R, X - 4 - 4 * i, r));
    const item = (i, ret) => {
      m.w32(u32(X - 0x14), i);
      return callAt(R, X - 0x18, ret, () => withRegs(R, { ebx: n, ebp: k, esi: i, edi: arr }, () => R.vcall(arr, 0x20, i)));
    };
    for (let i = 0; i < n; i++) {
      if (m.u32(m.u32(item(i, 0x0098580d))) === u32(k)) return u32(m.u32(item(i, 0x00985829)) + 4);
    }
    return 0;
  }
  // 00985840: the same or a static empty value; 009858a0: found or not
  // (both push k again)
  function findUnder(R, t, k, ret) {
    const X = R.sp;
    R.m.w32(u32(X - 4), k);
    return callAt(R, X - 8, ret, () => findValue(R, t, k));
  }
  function getValue(R, t, k) { return findUnder(R, t, k, 0x0098584a) || 0x00eeef44; }
  function hasValue(R, t, k) { return findUnder(R, t, k, 0x009858aa) ? 1 : 0; }
  // 00992c00 / 00992c40: the same through a holder (+0 -> object, table at
  // +4 of it, built by 00992720 when missing)
  function holderTable(R, h) {
    const o = R.m.u32(h);
    if (R.m.u32(o + 4) === 0) return 0;
    return R.m.u32(o + 4);
  }
  function holderHas(R, h, k) {
    const X = R.sp, t = holderTable(R, h);
    save(R, X - 4, 'esi');
    if (!t) return 0;
    R.m.w32(u32(X - 8), k);
    return callAt(R, X - 0xc, 0x00992c22, () => withRegs(R, { esi: R.m.u32(h) }, () => hasValue(R, t, k))) & 0xff ? 1 : 0;
  }
  function holderGet(R, h, k) {
    const t = holderTable(R, h);
    save(R, R.sp - 4, 'esi');
    if (!t) return 0x00eeef44;
    return getValue(R, t, k);            // (a jump: at the same esp)
  }

  const PORTS = {
    // arrays and lists
    0x009c9640: (R, a, i) => getAt(R, a, i, 8),
    0x004a30b0: (R, a, i) => getAt(R, a, i, 16),
    0x0079e100: (R, a, i) => getAt(R, a, i, 32),
    0x00985740: (R, a, i) => addrAt(R, a, i),
    0x004336e0: (R, a, d, f) => clear(R, a, d, f, 8),
    0x00758100: (R, a, d, f) => clear(R, a, d, f, 8),
    0x005d2f30: (R, a, d, f) => clear(R, a, d, f, 16),
    0x005e4330: (R, a, d, f) => clear(R, a, d, f, 32),
    0x005989e0: (R, a, d, f) => clearAll(R, a, d, f, 16),
    0x005e43a0: (R, a, d, f) => clearAll(R, a, d, f, 32),
    0x006c5910: (R, a, _d, f) => reset(R, a, f, 8, 0),
    0x006dcc10: (R, a, _d, f) => reset(R, a, f, 16, 0),
    0x004045d0: (R, a, _d, f) => reset(R, a, f, 16, 16),
    0x0047b200: (R, a, _d, f) => reset(R, a, f, 32, 32),
    0x007e9370: (R, l) => freeList(R, l, 0),
    0x007b0af0: (R, l) => freeList(R, l, 0x00461420),
    0x007caf60: (R, a) => zero2(R, a),
    0x007ce5c0: (R, a) => a,
    // dates
    0x00975bd0: (R, _, y) => leapAt(R, R.sp, y),
    0x009770e0: (R, _, mo, y) => monthDays(R, mo, y),
    0x009773e0: (R, d, day, mo, y, wd) => setDate(R, d, day, mo, y, wd),
    0x00995770: (R, d, c, day, mo, y, wd) => setSeasonDate(R, d, c, day, mo, y, wd),
    0x009757f0: (R, d, s) => readShortDate(R, d, s),
    0x009957d0: (R, d, s) => assignDate(R, d, s),
    0x009761a0: (R, d, n) => addDays(R, d, n),
    0x00995c20: (R, d, out, n) => addDaysTo(R, d, out, n),
    // RANDOM
    0x00982670: (R, t) => twist(R, t),
    0x009827c0: (R, t, s) => seed(R, t, s),
    0x00982810: (R, r, a, b) => setSeeds(R, r, a, b),
    // 00982980: set_seeds from a RANDOM_SEED passed by value (vftable, a, b)
    0x00982980: (R, r, _vt, a, b) => setSeeds(R, r, a, b),
    // MESSAGE
    0x0097f4b0: (R, s, n) => { framed(R, (m, E) => msgFrame(R, s, n, E)); return msgConstruct(R, s, n); },
    0x00981f20: (R, s) => {
      framed(R, (m, E, w) => { save(R, E - 4, 'esi'); w(E - 8, 0xb); w(E - 0xc, 0x00981f2a); msgFrame(R, s, 0xb, u32(E - 0xc), s); });
      return msgConstruct11(R, s);
    },
    0x0097f180: (R, s) => {
      framed(R, (m, E, w) => {
        save(R, E - 4, 'esi');
        const p = m.u32(u32(s + 0x14));
        if (p !== 0) { w(E - 8, p); w(E - 0xc, 0x0097f19e); }
      });
      return msgDestruct(R, s);
    },
    0x0097f1f0: (R, s, n) => msgReserve(R, s, n),
    0x0097f3d0: (R, s, p, n, got) => { writeLeft(R, s, n); return msgWrite(R, s, p, n, got); },
    0x00983b80: () => 1,
    // property tables
    0x009824d0: (R, _, k) => regValue(R, k),
    0x00983190: (R, a) => ownerCall(R, a),
    // 00984f30: the property type's vf +0x34 for a pointer value: the
    // pointer itself ([value]); no row of its own in the ledgers (it has no
    // function start in the export)
    0x00984f30: (R, _t, v) => R.m.u32(v),
    0x009857f0: (R, t, k) => findValue(R, t, k),
    0x00985840: (R, t, k) => getValue(R, t, k),
    0x009858a0: (R, t, k) => hasValue(R, t, k),
    0x00992c00: (R, h, k) => holderHas(R, h, k),
    0x00992c40: (R, h, k) => holderGet(R, h, k),
  };

  const api = { PORTS, leap, monthDays, setDate, reg, withRegs, callAt, addDays, twist, seed, setSeeds, msgConstruct, msgWrite, msgReserve,
    clear, getAt, errorLog };
  if (node && module.exports) module.exports = api;
  else root.CMGameUtil = api;
})(this);
