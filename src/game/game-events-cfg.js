// W1-K: the match-event configuration (cm0304.exe 4.1.5): the load step
// 0043c3b1 calls MATCH_EVENT_HANDLER::load_config 008ef950, which reads
// data/match events/events.cfg (a UTF-16 text file) into the event table
// at 00eecb9c: 728 events (0x30 bytes, 008ef6d0), each with an array of
// event texts (0x28 bytes, 008ea0c0: two u16 and three strings).
//
// The file's lines, by their first character:
//   '=' an event: id, eight byte values, two optional strings;
//   '>' a text of the current event: two u16 values;
//   'I' 'R' 'i' 'r' (INGAME / REPORT / REPLAY ...): one of the current
//       text's three strings, "<kind> <language>: <text>"; the text is
//       checked for "<X" tags;
//   LF, CR, '#' and empty lines are skipped; anything else is logged.
// Errors go to the game's log (00981390) and parsing goes on.
//
// The ports keep the original's frame: 008ef950's locals sit at their
// offsets from its esp after the prologue (`F`), and every call is made
// with R.sp at the callee's entry esp in the original (the arguments the
// original pushes plus the return address), so that the callees' frames
// lie where the original's do.
//
// Also here, as runtime ports (`+` rows of tools/game-oracle/
// w1k-claims.tsv): callees of this step that belong to other legs and had
// no port (00401230, 007ffc20, 009797b0, 0097a7e0, 0097ba10, 0097bb50), and
// the string-heap functions of leg K that src/core/string-alloc.js already
// implements (009c5710, 009c6220, 009c6690).
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const SA = node ? require('../core/string-alloc.js') : root.CMStringAlloc;
  const CRT = node ? require('../core/crt.js') : root.CMCrt;
  const u32 = v => v >>> 0;
  const s16 = v => (v << 16) >> 16;

  const EVENTS = 0x00eecb9c;          // the event table (pointer array: vftable, +4 buffer, +8 count, +0xc capacity)
  const LANGUAGE = 0x00d54f6c;        // the current language object (vf2: its id)
  const LOADED = 0x00d2ac98;          // language id of the loaded table (-1: none)
  const NEW_HANDLER_THIS = 0x00eecc70;
  const VT_TEXT_ARRAY = 0x00c43298;
  const VT_STRING = 0x00ab53f8;
  const VT_FILE_STREAM = 0x00ab5384, VT_DATA_STREAM = 0x00ab535c;
  const EMPTY = 0x00ab6849;           // an empty narrow string

  // -- the CRT stand-ins of the oracle (tools/game-oracle/crtfmt.py) ----------------
  // They are Python in the oracle: their reads are not the original's code,
  // so they read memory through the class's own accessor, past the read
  // log of src/test/game-trace.js (which wraps the instance's).
  const rawU16 = (m, a) => Object.getPrototypeOf(m).u16.call(m, u32(a));
  function wstr(m, a) {
    let s = '';
    for (let p = u32(a), c; (c = rawU16(m, p)); p = u32(p + 2)) s += String.fromCharCode(c);
    return s;
  }
  // Python's str.isspace() for one UTF-16 unit
  const PY_SPACE = new Set([9, 10, 11, 12, 13, 0x1c, 0x1d, 0x1e, 0x1f, 0x20, 0x85, 0xa0, 0x1680, 0x2000, 0x2001, 0x2002,
    0x2003, 0x2004, 0x2005, 0x2006, 0x2007, 0x2008, 0x2009, 0x200a, 0x2028, 0x2029, 0x202f, 0x205f, 0x3000]);
  const isSpace = ch => PY_SPACE.has(ch.charCodeAt(0));
  // crtfmt.wcstol(s, end = 0, base 10): leading white space, a sign, decimal
  // digits; clamped to i32
  function wcstol10(m, s) {
    const t = wstr(m, s);
    let j = 0;
    while (j < t.length && isSpace(t[j])) j++;
    let k = j;
    if (k < t.length && (t[k] === '+' || t[k] === '-')) k++;
    let e = k;
    while (e < t.length && t[e] >= '0' && t[e] <= '9') e++;
    if (e === k) return 0;
    let v = BigInt(t.slice(k, e));
    if (t[j] === '-') v = -v;
    if (v > 0x7fffffffn) v = 0x7fffffffn;
    if (v < -0x80000000n) v = -0x80000000n;
    return u32(Number(v));
  }
  // crtfmt.swscanf(s, L"%x", p): white space, a sign, hex digits (no "0x"
  // prefix: "0x1f" reads as 0, as the oracle's stand-in does); the value
  // stored at p when there is one
  function swscanfHex(m, s, p) {
    const t = wstr(m, s);
    let pos = 0;
    while (pos < t.length && isSpace(t[pos])) pos++;
    if (pos >= t.length) return;
    let j = pos;
    if (t[j] === '+' || t[j] === '-') j++;
    let k = j;
    while (k < t.length && /[0-9a-fA-F]/.test(t[k])) k++;
    if (k === j) return;
    let v = BigInt('0x' + t.slice(j, k));
    if (t[pos] === '-') v = -v;
    m.w32(u32(p), Number(BigInt.asUintN(32, v)));
  }

  // -- small leg-K functions -----------------------------------------------------------
  // 00979ab0: 1 for space, tab, LF, CR
  function isWs(c) {
    c &= 0xffff;
    return c === 0x20 || c === 9 || c === 0xa || c === 0xd ? 1 : 0;
  }
  // 0050b1d0: unit i of the string whose node pointer is at pp; 0 past the
  // end (i == length reads the terminator). Callers use the low 16 bits.
  function unitAt(R, pp, i) {
    const m = R.m;
    const d = m.u32(pp);
    if (u32(i) > m.u16(u32(d + 4))) return 0;
    return m.u16(u32(m.u32(u32(d + 8)) + 2 * u32(i)));
  }
  // 0097a0f0: a STRING as a number: "0x.." through swscanf %x (the result
  // starts as `this`, the slot's old contents); digits, '-' (once) and white
  // space through wcstol base 10; otherwise the first four units' low bytes
  // packed big-endian, padded with spaces (0 when empty)
  function toNumber(R, s) {
    const m = R.m;
    const d = m.u32(u32(s + 4));
    const len = m.u16(u32(d + 4));
    const buf = m.u32(u32(d + 8));
    if (m.u16(buf) === 0x30 && m.u16(u32(d + 4)) >= 1 && m.u16(u32(buf + 2)) === 0x78) {
      const sp = R.sp;
      try {
        const slot = R.alloca(4);
        m.w32(slot, u32(s));
        swscanfHex(m, buf, slot);
        return m.u32(slot);
      } finally { R.sp = sp; }
    }
    let minus = false, packed = false;
    for (let i = 0; i < len; i++) {
      const c = m.u16(u32(m.u32(u32(d + 8)) + 2 * i));
      if (c === 0x2d) {
        if (minus) { packed = true; break; }
        minus = true;
      } else if (!((c >= 0x30 && c <= 0x39) || c === 0x20 || c === 9 || c === 0xa || c === 0xd)) { packed = true; break; }
    }
    if (!packed) return wcstol10(m, m.u32(u32(d + 8)));
    const n = m.u16(u32(d + 4)), b = m.u32(u32(d + 8));
    const c0 = m.u16(b);
    const c1 = n >= 1 ? m.u16(u32(b + 2)) & 0xff : 0;
    const c2 = n >= 2 ? m.u16(u32(b + 4)) & 0xff : 0;
    const c3 = n >= 3 ? m.u16(u32(b + 6)) & 0xff : 0;
    if (len === 1) return u32((c0 << 24) | 0x202020);
    if (len === 2) return u32((((c1 | (c0 << 8)) << 16) | 0x2020));
    if (len === 3) return u32(((((c1 | (c0 << 8)) << 8) | c2) << 8) | 0x20);
    return u32(((((c1 | (c0 << 8)) << 8) | c2) << 8) | c3);
  }
  // 0097bde0: assign a wide C string (0097b290 on the old node, then the new
  // node into +4); returns the string
  function assignW(R, s, w) {
    const m = R.m;
    let n = 0;
    while (m.u16(u32(w + 2 * n)) !== 0) n++;
    m.w32(u32(s + 4), u32(R.call(0x0097b290, m.u32(u32(s + 4)), w, n)));
    return u32(s);
  }
  // 009747d0: the next character of a text stream: the pushed-back one
  // (+0x41c) or the next unit from the file (byte order by +4: -1 bytes, 1
  // as stored, else swapped); -1 at the end or when +0x434 is set
  function nextChar(R, s) {
    const m = R.m;
    if (m.u32(u32(s + 0x434)) !== 0) return 0xffffffff;
    const c = m.u32(u32(s + 0x41c));
    if (c !== 0xffffffff) { m.w32(u32(s + 0x41c), 0xffffffff); return c; }
    if (m.u32(u32(s + 4)) === 0xffffffff) return u32(R.env.fgetc(m.u32(u32(s + 0xc))));
    const w = R.fgetwc(m.u32(u32(s + 0xc))) & 0xffff;
    if (w === 0xffff) return 0xffffffff;
    return m.u32(u32(s + 4)) === 1 ? w : ((w >> 8) | ((w & 0xff) << 8));
  }
  // 009754e0: read a line (to CR, LF, CRLF or the end) into the STRING str;
  // a line over 0x3ff units keeps only its last part (the 0x800-byte buffer
  // is assigned, not appended, each time it fills); a CR not followed by LF
  // is pushed back (+0x41c)
  function readLine(R, s, str) {
    const m = R.m;
    if (m.u32(u32(s + 0x434)) !== 0) return;
    const E = R.sp;
    const BUF = u32(E - 0x800), DONE = u32(E - 0x801);
    try {
      R.alloca(0x804);
      R.sp = u32(E - 0x81c);
      R.call(0x0097cf10, str, 0x00c45514);
      R.sp = u32(E - 0x814);
      m.w16(BUF, 0);
      m.w8(DONE, 0);
      let p = BUF, c = 0;
      do {
        let flush = false;
        if (m.u32(u32(s + 0x434)) !== 0) { c = 0xffffffff; m.w8(DONE, 1); flush = true; } else {
          c = m.u32(u32(s + 0x41c));
          let end = false;
          if (c !== 0xffffffff) m.w32(u32(s + 0x41c), 0xffffffff);
          else if (m.u32(u32(s + 4)) === 0xffffffff) c = u32(R.env.fgetc(m.u32(u32(s + 0xc))));
          else {
            const w = R.fgetwc(m.u32(u32(s + 0xc))) & 0xffff;
            if (w === 0xffff) { c = 0xffffffff; end = true; } else c = m.u32(u32(s + 4)) === 1 ? w : ((w >> 8) | ((w & 0xff) << 8));
          }
          if (end || c === 0xd || c === 0xa || c === 0xffffffff) { m.w8(DONE, 1); flush = true; } else {
            m.w16(p, c);
            p = u32(p + 2);
            if (((p - BUF) & ~1) === 0x7fe) flush = true;
          }
        }
        if (flush) {
          m.w16(p, 0);
          R.sp = u32(E - 0x81c);
          R.call(0x0097bde0, str, BUF);
          R.sp = u32(E - 0x814);
          p = BUF;
        }
      } while (m.u8(DONE) === 0);
      if (c === 0xd) {
        R.sp = u32(E - 0x80c);
        const n = R.call(0x009747d0, s);
        if (u32(n) !== 0xa) m.w32(u32(s + 0x41c), n);
      }
    } finally { R.sp = E; }
  }

  // 008ea0c0: an event text: three STRINGs at +4, +0x10, +0x1c
  function textNew(R, p) {
    const m = R.m, E = R.sp;
    try {
      R.sp = u32(E - 0x18);
      for (const o of [4, 0x10, 0x1c]) {
        R.call(0x0097ac30, u32(p + o));
        m.w32(u32(p + o), VT_STRING);
      }
    } finally { R.sp = E; }
    return u32(p);
  }
  // 008ef420: its destructor body (the strings in reverse order)
  function textFree(R, p) {
    const E = R.sp;
    try {
      R.sp = u32(E - 0x18);
      for (const o of [0x1c, 0x10, 4]) R.call(0x00401290, u32(p + o));
    } finally { R.sp = E; }
  }
  // 008ef400 (text array vf10): delete the element in slot *q
  function textDelete(R, a, q) {
    const p = R.m.u32(u32(q));
    if (p !== 0) {
      const E = R.sp;
      try {
        R.sp = u32(E - 8); R.call(0x008ef420, p);
        R.sp = u32(E - 0xc); R.call(0x009740b0, 0, p);
      } finally { R.sp = E; }
    }
  }
  // 008ef6d0: an event: empty text array at +8 (+0xc buffer, +0x10 u16
  // count), STRINGs at +0x18 and +0x24, +0x14 = 0
  function eventNew(R, p) {
    const m = R.m, E = R.sp;
    m.w32(u32(p + 0xc), 0);
    m.w16(u32(p + 0x10), 0);
    m.w32(u32(p + 8), VT_TEXT_ARRAY);
    try {
      R.sp = u32(E - 0x1c);
      R.call(0x0097ac30, u32(p + 0x18));
      m.w32(u32(p + 0x18), VT_STRING);
      R.call(0x0097ac30, u32(p + 0x24));
      m.w32(u32(p + 0x24), VT_STRING);
    } finally { R.sp = E; }
    m.w32(u32(p + 0x14), 0);
    return u32(p);
  }
  // 008ef780: make the 728 events once (the table empty), then clear every
  // event's texts (array vf6 with delete and free), its eight bytes and
  // +0x14; no table loaded
  function eventsReset(R) {
    const m = R.m, E = R.sp;
    try {
      if (m.u32(EVENTS + 8) === 0) {
        for (let k = 0x2d8; k; k--) {
          R.sp = u32(E - 0x20);
          const p = u32(R.call(0x009740c0, 0, 0x30));
          let e = 0;
          if (p !== 0) { R.sp = u32(E - 0x20); e = u32(R.call(0x008ef6d0, p)); }
          if (m.u32(EVENTS + 8) === m.u32(EVENTS + 0xc)) {
            const cap = u32(m.u32(EVENTS + 0xc) + 0x2d8);
            m.w32(EVENTS + 0xc, cap);
            R.sp = u32(E - 0x24);
            m.w32(EVENTS + 4, u32(R.call(0x00401050, NEW_HANDLER_THIS, m.u32(EVENTS + 4), u32(cap << 2))));
          }
          m.w32(u32(m.u32(EVENTS + 4) + 4 * m.u32(EVENTS + 8)), e);
          m.w32(EVENTS + 8, u32(m.u32(EVENTS + 8) + 1));
        }
      }
      for (let i = 0; i < 0x2d8; i++) {
        R.sp = u32(E - 0x20);
        const e = u32(R.vcall(EVENTS, 0x24, i));
        R.sp = u32(E - 0x24);
        R.vcall(u32(e + 8), 0x18, 1, 1);
        for (const o of [0, 1, 2, 3, 7, 4, 5, 6]) m.w8(u32(e + o), 0);
        m.w32(u32(e + 0x14), 0);
      }
      m.w32(LOADED, 0xffffffff);
    } finally { R.sp = E; }
  }
  // 004f93f0 (text array vf1): append p (grow by one, 004f94a0 without
  // clearing); returns the new count - 1
  function textAppend(R, a, p) {
    const m = R.m, E = R.sp;
    try {
      R.sp = u32(E - 0x10);
      R.call(0x004f94a0, a, (m.u16(u32(a + 8)) + 1) & 0xffff, 0);
    } finally { R.sp = E; }
    m.w32(u32(m.u32(u32(a + 4)) + 4 * s16(m.u16(u32(a + 8)))), p);
    m.w16(u32(a + 8), m.u16(u32(a + 8)) + 1);
    return u32(s16(m.u16(u32(a + 8))) - 1);
  }
  // 004f94a0: resize the buffer to n (i16) slots (00401050); with `clear`,
  // zero the slots from the count up to n
  function textResize(R, a, n, clear) {
    const m = R.m, E = R.sp;
    const k = s16(n);
    let b;
    try {
      R.sp = u32(E - 0x18);
      b = u32(R.call(0x00401050, NEW_HANDLER_THIS, m.u32(u32(a + 4)), u32(k * 4)));
    } finally { R.sp = E; }
    m.w32(u32(a + 4), b);
    if (clear & 0xff) {
      const c = s16(m.u16(u32(a + 8)));
      const cnt = u32(k - c);
      // rep stosd: a count below the old one (a wrapped ecx) runs off the heap
      if (cnt > 0x01000000) throw new Error('004f94dc: rep stosd of 0x' + cnt.toString(16) + ' dwords');
      for (let i = cnt, p = u32(b + 4 * c); i !== 0; i = u32(i - 1), p = u32(p + 4)) m.w32(p, 0);
    }
  }
  // 00458d10 (text array vf4): remove element i (i16): with `del` its
  // delete (vf10) first; with `keep` (order kept) the rest moves down,
  // otherwise the last element takes its place (by vf4 on the last one,
  // again with `del`, and keep 0); the count drops by one
  function textRemove(R, a, i, del, keep) {
    const m = R.m, E = R.sp;
    const k = s16(i);
    if (del & 0xff) {
      try {
        R.sp = u32(E - 0x14);
        // esi, edi as the callee saves them (00458d19 sets di alone)
        const g = R.regs, edi = g ? g.edi : undefined;
        if (g) R.regs = Object.assign({}, g, { esi: a }, edi === undefined || edi === null ? {} : { edi: u32((edi & ~0xffff) | (i & 0xffff)) });
        try { R.vcall(a, 0x28, u32(m.u32(u32(a + 4)) + 4 * k)); } finally { R.regs = g; }
      } finally { R.sp = E; }
    }
    if (!(keep & 0xff)) {
      const n = m.u16(u32(a + 8));
      if (k !== s16(n) - 1) {
        const buf = m.u32(u32(a + 4));
        const x = m.u32(u32(buf + 4 * k));
        const last = u32(s16(n - 1) << 2);
        m.w32(u32(buf + 4 * k), m.u32(u32(last + buf)));
        m.w32(u32(last + m.u32(u32(a + 4))), x);
        try {
          R.sp = u32(E - 0x20);
          R.vcall(a, 0x10, (m.u16(u32(a + 8)) - 1) & 0xffff, del, 0);
        } finally { R.sp = E; }
        return;
      }
    }
    for (let j = k; j < s16(m.u16(u32(a + 8))) - 1; j++) {
      const b = m.u32(u32(a + 4));
      m.w32(u32(b + 4 * j), m.u32(u32(b + 4 * j + 4)));
    }
    m.w16(u32(a + 8), m.u16(u32(a + 8)) - 1);
  }

  // -- other legs' callees with no port ------------------------------------------------
  // 007ffc20 (J3; text array vf6): with `del` each element's delete (vf10)
  // and its slot zeroed; with `free` the buffer freed; count 0
  function arrayClear(R, a, del, free) {
    const m = R.m, E = R.sp;
    if (m.u32(u32(a + 4)) !== 0) {
      if (del & 0xff) {
        for (let i = 0; i < s16(m.u16(u32(a + 8))); i++) {
          try {
            R.sp = u32(E - 0x18);
            R.vcall(a, 0x28, u32(m.u32(u32(a + 4)) + 4 * i));
          } finally { R.sp = E; }
          m.w32(u32(m.u32(u32(a + 4)) + 4 * i), 0);
        }
      }
      if ((free & 0xff) && m.u32(u32(a + 4)) !== 0) {
        R.free(m.u32(u32(a + 4)));
        m.w32(u32(a + 4), 0);
      }
    }
    m.w16(u32(a + 8), 0);
  }
  // 0097ba10 (J3): append one unit to the text whose node pointer is at pp
  // (004b1710 for room, 0047a710 copies the unit from the argument's slot),
  // then the current small-text pool's vf2; returns pp
  function appendUnit(R, pp, c) {
    const m = R.m, E = R.sp, old = R.regs;
    ['ebx', 'esi', 'edi'].forEach((r, j) => { const x = old && old[r]; if (x !== undefined && x !== null) m.w32(u32(E - 4 - 4 * j), x); });
    const g = R.regs = Object.assign({}, old, { edi: u32(pp) });
    try {
      const slot = u32(E + 4);           // the argument's own slot (the caller's frame)
      m.w32(slot, c);
      R.sp = u32(E - 0x14);
      const d = u32(R.call(0x004b1710, m.u32(pp), m.u16(u32(m.u32(pp) + 4)) + 1));
      const at = u32(m.u32(u32(d + 8)) + 2 * m.u16(u32(d + 4)));
      R.sp = u32(E - 0x1c);
      g.esi = d; g.ebx = at;
      R.call(0x0047a710, 0, at, slot, 1);
      m.w16(u32(at + 2), 0);
      m.w16(u32(d + 4), m.u16(u32(d + 4)) + 1);
      R.sp = u32(E - 0x10);
      R.vcall(m.u32(0x00d4bd14), 8);
      m.w32(pp, d);
    } finally { R.sp = E; R.regs = old; }
    return u32(pp);
  }
  // 0097bb50 (J3): append one unit to a STRING; returns it
  function appendChar(R, s, c) {
    const E = R.sp, old = R.regs;
    if (old && old.esi !== undefined && old.esi !== null) R.m.w32(u32(E - 4), old.esi);
    R.m.w32(u32(E - 8), c); R.m.w32(u32(E - 0xc), 0x0097bb60);
    try {
      R.sp = u32(E - 0xc);
      if (old) R.regs = Object.assign({}, old, { esi: u32(s) });
      R.call(0x0097ba10, u32(s + 4), c);
    } finally { R.sp = E; R.regs = old; }
    return u32(s);
  }
  // 009797b0 (I): n bytes widened into units, backwards when dst is above
  // src; eax as the original leaves it
  function widen(R, dst, src, n) {
    SA.widen(R.m, dst, src, n);
    n |= 0;
    if (u32(dst) <= u32(src)) return n > 0 ? u32(n) : 0;
    return n > 0 ? 0xffffffff : u32(n - 1);
  }
  // 0097a7e0 (I): 1 when the two STRINGs' texts are equal (wcscoll, the
  // "C" locale)
  function equals(R, s, t) {
    const m = R.m;
    const b = m.u32(u32(m.u32(u32(t + 4)) + 8));
    const a = m.u32(u32(m.u32(u32(s + 4)) + 8));
    // wcscoll is a Python stand-in in the oracle (machine._wcscoll: both
    // texts whole, then compared): its reads are not the original's code
    return wstr(m, a) === wstr(m, b) ? 1 : 0;
  }

  // -- MATCH_EVENT_HANDLER::load_config 008ef950 --------------------------------------
  // The frame: F = entry esp - 0x5a0 (after the prologue's pushes). Locals
  // (F +): 0x14 STRING message, 0x20 STRING line, 0x2c STRING token, 0x38
  // the language folder name, 0x3c line length, 0x40 current event (also
  // the sum of the texts' weights), 0x44 line number, 0x4c FOLDER, 0x11c
  // FILE_NAME, 0x158 FILE_STREAM; temporaries 0x58 0x64 0x70 0x7c 0xc8; the
  // FILE_TYPE passed by value at F - 0x1c.
  // Language id -> folder name (008efa80, ids 6..0x20; else 00c43554)
  const FOLDERS = { 6: 0x00c43580, 7: 0x00c435ac, 0xa: 0x00c435c8, 0xb: 0x00aced44, 0xf: 0x00c435b4, 0x10: 0x00aced38,
    0x11: 0x00c43570, 0x12: 0x00c43588, 0x13: 0x00c435bc, 0x16: 0x00c435a0, 0x18: 0x00aced30, 0x19: 0x00c43578,
    0x1e: 0x00c43598, 0x20: 0x00c43590 };
  // "<X" tags allowed in a text (008f0fbd, table 008f1288)
  const TAGS = new Set('CDFNOPRTYcdfnoprty'.split('').map(c => c.charCodeAt(0)));

  function loadConfig(R) {
    const m = R.m, E = R.sp;
    const F = u32(E - 0x5a0);
    const MSG = u32(F + 0x14), LINE = u32(F + 0x20), TOK = u32(F + 0x2c);
    const FOLDER = u32(F + 0x4c), NAME = u32(F + 0x11c), FS = u32(F + 0x158), FTYPE = u32(F - 0x1c);
    // calls with R.sp at the callee's entry esp: `d` dwords pushed below F;
    // when they are exactly the arguments, they are stored where the
    // original pushes them (the FILE_TYPE passed by value is not)
    const push = (d, a) => { if (d === a.length) a.forEach((v, k) => m.w32(u32(F - 4 * d + 4 * k), v)); };
    const cl = (d, addr, ecx, ...a) => { push(d, a); R.sp = u32(F - 4 * d - 4); return R.call(addr, ecx, ...a); };
    const vc = (d, obj, slot, ...a) => { push(d, a); R.sp = u32(F - 4 * d - 4); return R.vcall(obj, slot, ...a); };
    const ev = i => u32(vc(1, EVENTS, 0x24, i));
    const texts = i => u32(ev(i) + 8);
    const lineD = () => m.u32(u32(LINE + 4));
    const lineLen = () => m.u16(u32(lineD() + 4));
    const at = i => (u32(i) > lineLen() ? 0 : m.u16(u32(m.u32(u32(lineD() + 8)) + 2 * i)));
    const ws = i => (cl(1, 0x00979ab0, 0, at(i)) & 0xff) !== 0;
    const tokEmpty = () => m.u16(u32(m.u32(u32(TOK + 4)) + 4)) === 0;
    const strEmpty = p => m.u16(u32(m.u32(u32(p)) + 4)) === 0;
    let cur = 0xffffffff, lineNo = 0, flags = 0;
    // the error message to the log: "<line number>: <text>" (0097ef40 into a
    // temporary at F + tmp)
    const logLine = (tmp, text) => {
      cl(1, 0x0097cef0, MSG, 0x00c43500);
      const r = u32(cl(1, 0x0097ef40, u32(F + tmp), lineNo));
      cl(1, 0x0097bb70, MSG, r === 0 ? 0 : u32(r + 4));
      cl(0, 0x0097acb0, u32(F + tmp));
      cl(1, 0x0097bdb0, MSG, 0x00aeb854);
      cl(1, 0x0097bdb0, MSG, text);
      cl(3, 0x00981390, 0, 1, MSG, 0);
    };
    // skip white space from i up to end
    const skipWs = (i, end) => { while (i < end && ws(i)) i++; return i; };
    // the token: emptied, then units from i up to end or the stop unit;
    // [i, found stop]
    const clear = () => { cl(1, 0x0097cef0, TOK, EMPTY); };
    const scan = (i, end, stop) => {
      for (; i < end; i++) {
        if (u32(i) <= lineLen() && at(i) === stop) return [i, true];
        cl(1, 0x0097bb50, TOK, at(i));
      }
      return [i, false];
    };
    const number = () => cl(0, 0x0097a0f0, TOK);
    const comma = (i, c) => ((cl(1, 0x0050b1d0, u32(LINE + 4), i) & 0xffff) === c ? i + 1 : i);

    // 0x3d: '=' id, eight bytes, two strings
    function eventLine(len) {
      if (cur !== 0xffffffff) {
        // the previous event: drop its last text when all its strings are empty
        if (m.u16(u32(ev(cur) + 0x10)) !== 0) {
          const n = m.u16(u32(ev(cur) + 0x10));
          const t = u32(vc(1, texts(cur), 0x24, u32(n - 1)));
          if (strEmpty(t + 8) && strEmpty(t + 0x14) && strEmpty(t + 0x20)) {
            const a = texts(cur);
            vc(3, a, 0x10, u32(s16(m.u16(u32(ev(cur) + 0x10))) - 1), 1, 1);
          }
        }
        if (m.u16(u32(ev(cur) + 0x10)) === 0) logLine(0x110, 0x00c434e4);
        // weights: +0x14 times ten, each text's first u16 becomes
        // +0x14 / its old value; +0x14 = their sum
        const e = ev(cur);
        m.w32(u32(e + 0x14), u32(m.i32(u32(e + 0x14)) * 10));
        let sum = 0;
        if (s16(m.u16(u32(ev(cur) + 0x10))) > 0) {
          let i = 0;
          do {
            if (strEmpty(u32(vc(1, texts(cur), 0x24, i)) + 8)) logLine(0xa4, 0x00c434c4);
            const t1 = u32(vc(1, texts(cur), 0x24, i));
            const t2 = u32(vc(1, texts(cur), 0x24, i));
            const x = m.i32(u32(ev(cur) + 0x14)), d = m.i16(t1);
            if (d === 0 || (x === -0x80000000 && d === -1)) throw new Error('008eff10: integer division fault');
            m.w16(t2, (x / d) | 0);
            sum = (sum + m.i16(u32(vc(1, texts(cur), 0x24, i)))) | 0;
            i++;
          } while (i < s16(m.u16(u32(ev(cur) + 0x10))));
        }
        m.w32(u32(ev(cur) + 0x14), u32(sum));
      }
      let i = 1;
      if (len > 1) i = skipWs(1, len);
      clear();
      let found = false;
      if (i < len) [i, found] = scan(i, len, 0x2c);
      if (!found) {
        logLine(0xec, 0x00c434a0);
        cur = 0xffffffff;
        return;
      }
      const id = u32(number());
      cur = id;
      i = comma(i, 0x2c);
      for (let k = 0; k < 8; k++) {
        i = skipWs(i, len);
        clear();
        [i] = scan(i, len, 0x2c);
        const e = ev(id);
        const v = number();
        m.w8(u32(e + k), v & 0xff);
        i = comma(i, 0x2c);
      }
      i = skipWs(i, len);
      clear();
      [i] = scan(i, len, 0x2c);
      if (!tokEmpty()) cl(1, 0x0097ab00, u32(ev(id) + 0x18), TOK);
      i = comma(i, 0x2c);
      i = skipWs(i, len);
      clear();
      [i] = scan(i, len, 0x2c);
      if (!tokEmpty()) cl(1, 0x0097ab00, u32(ev(cur) + 0x24), TOK);
    }

    // 0x3e: '>' a text of the current event: two u16
    function textLine(len) {
      if (cur === 0xffffffff) { logLine(0xbc, 0x00c43478); return; }
      let t = 0, reuse = false;
      if (m.u16(u32(ev(cur) + 0x10)) !== 0) {
        const n = m.u16(u32(ev(cur) + 0x10));
        t = u32(vc(1, texts(cur), 0x24, u32(n - 1)));
        reuse = strEmpty(t + 8) && strEmpty(t + 0x14) && strEmpty(t + 0x20);
      }
      if (!reuse) {
        const p = u32(cl(1, 0x009740c0, 0, 0x28));
        t = p === 0 ? 0 : u32(cl(0, 0x008ea0c0, p));
        if (t === 0) { logLine(0x8c, 0x00c4344c); return; }
        vc(1, texts(cur), 4, t);
      }
      let i = 1;
      if (len > 1) i = skipWs(1, len);
      clear();
      [i] = scan(i, len, 0x2c);
      const v = number();
      m.w16(t, v);
      let w = s16(v);
      if (m.i32(u32(ev(cur) + 0x14)) > w) w = m.i32(u32(ev(cur) + 0x14));
      m.w32(u32(ev(cur) + 0x14), u32(w));
      i = comma(i, 0x2c);
      i = skipWs(i, len);
      clear();
      [i] = scan(i, len, 0x2c);
      m.w16(u32(t + 2), number());
    }

    // 0x49 0x52 0x69 0x72: "<kind> <language>: <text>" into one of the last
    // text's strings (+4 INGAME, +0x10 REPORT, else +0x1c), when that one
    // is still empty and the language is the common one or the current one
    function stringLine(len) {
      if (cur === 0xffffffff) { logLine(0xd4, 0x00c4341c); return; }
      if (m.u16(u32(ev(cur) + 0x10)) === 0) { logLine(0x104, 0x00c433ec); return; }
      clear();
      let i = 0;
      while (i < len) {
        if (ws(i)) break;
        cl(1, 0x0097bb50, TOK, at(i));
        i++;
      }
      cl(1, 0x0097cd70, u32(F + 0x7c), 0x00c433e4);
      const isIngame = u32(cl(1, 0x0097a3d0, TOK, u32(F + 0x7c))) === 0;
      cl(0, 0x0097acb0, u32(F + 0x7c));
      let str;
      if (isIngame) {
        const n = m.u16(u32(ev(cur) + 0x10));
        str = u32(vc(1, texts(cur), 0x24, u32(n - 1)) + 4);
      } else {
        cl(1, 0x0097cd70, u32(F + 0x64), 0x00c433dc);
        const isReport = u32(cl(1, 0x0097a3d0, TOK, u32(F + 0x64))) === 0;
        cl(0, 0x0097acb0, u32(F + 0x64));
        const c = cur;
        const n = m.u16(u32(ev(c) + 0x10));
        str = u32(vc(1, texts(c), 0x24, u32(n - 1)) + (isReport ? 0x10 : 0x1c));
      }
      const pp = u32(str + 4);
      if (m.u16(u32(m.u32(pp) + 4)) !== 0) { logLine(0x98, 0x00c433a8); return; }
      i = skipWs(i, len);
      clear();
      let found = false;
      if (i < len) [i, found] = scan(i, len, 0x3a);
      if (!found) {
        logLine(0xb0, 0x00c4337c);
        cur = 0xffffffff;
      }
      // the language: the common one (00c4336c) or the current one's folder
      cl(1, 0x0097cd70, u32(F + 0x58), 0x00c4336c);
      flags |= 1;
      let ok = (cl(1, 0x0097a7e0, TOK, u32(F + 0x58)) & 0xff) !== 0;
      if (!ok) {
        cl(1, 0x0097cd70, u32(F + 0x70), m.u32(u32(F + 0x38)));
        flags |= 2;
        ok = (cl(1, 0x0097a7e0, TOK, u32(F + 0x70)) & 0xff) !== 0;
      }
      if (flags & 2) { flags &= ~2; cl(0, 0x0097acb0, u32(F + 0x70)); }
      if (flags & 1) { flags &= ~1; cl(0, 0x0097acb0, u32(F + 0x58)); }
      if (!ok) return;
      i = comma(i, 0x3a);
      i = skipWs(i, len);
      const sub = u32(cl(3, 0x0097cb50, LINE, u32(F + 0xc8), i, u32(len - 1)));
      cl(1, 0x0097ab00, str, sub);
      cl(0, 0x0097acb0, u32(F + 0xc8));
      // the tags: '<' must be followed by one of TAGS
      if (m.u16(u32(m.u32(pp) + 4)) === 0) return;
      let k = 0;
      do {
        if ((cl(1, 0x0050b1d0, pp, k) & 0xffff) === 0x3c && !TAGS.has(cl(1, 0x0050b1d0, pp, k + 1) & 0xffff)) {
          logLine(0xe0, 0x00c43348);
        }
        k++;
      } while (k < m.u16(u32(m.u32(pp) + 4)));
    }

    try {
      R.sp = u32(E - 0x5a0);   // the frame as the stack held it: no 0xcd fill
      cl(0, 0x0097ac30, MSG);
      cl(1, 0x009800e0, FOLDER, 0x00eee4f8);
      cl(0, 0x0097ac30, LINE);
      cl(0, 0x0097ac30, TOK);
      cl(0, 0x00401110, FS);
      const lang = () => {
        const l = m.u32(LANGUAGE);
        return l === 0 ? 0xffffffff : u32(vc(0, l, 8));
      };
      const finish = () => {
        cl(0, 0x0097acb0, TOK);
        cl(0, 0x0097acb0, LINE);
        cl(0, 0x0097f700, FOLDER);
        cl(0, 0x0097acb0, MSG);
      };
      if (m.u32(LOADED) === lang()) {
        // already loaded for this language
        m.w32(FS, VT_FILE_STREAM);
        cl(0, 0x00975390, FS);
        m.w32(FS, VT_DATA_STREAM);
        finish();
        return 1;
      }
      const id = lang();
      m.w32(u32(F + 0x38), (id | 0) > 0xf4242 ? 0x00c43554 :
        id === 0xf4242 ? 0x00c4355c : (FOLDERS[u32(id - 6) <= 0x1a ? id : -1] || 0x00c43554));
      cl(0, 0x008ef780, 0);
      cl(1, 0x00981770, NAME, 0x00c43544);
      cl(1, 0x0097f940, FOLDER, NAME);
      cl(1, 0x00981770, NAME, 0x00c4353c);
      m.w32(FTYPE, 0x00ab534c);
      m.w32(FTYPE, 0x00ab60ac);
      cl(8, 0x00401090, FTYPE, 0x00c43534);
      if ((cl(9, 0x009750a0, FS, FOLDER, NAME, FTYPE, 0, 0, 0) & 0xff) === 0) {
        cl(0, 0x00401170, FS);
        cl(0, 0x0097acb0, TOK);
        cl(0, 0x0097acb0, LINE);
        cl(0, 0x0097f700, FOLDER);
        cl(0, 0x0097acb0, MSG);
        return 0;
      }
      if ((cl(0, 0x00974730, FS) & 0xff) === 0) {
        do {
          cl(1, 0x009754e0, FS, LINE);
          const len = lineLen();
          lineNo = u32(lineNo + 1);
          if (len !== 0) {
            const c = m.u16(m.u32(u32(lineD() + 8)));
            if (c === 0xa || c === 0xd || c === 0x23) { /* skipped */ } else if (c === 0x3d) eventLine(len);
            else if (c === 0x3e) textLine(len);
            else if (c === 0x49 || c === 0x52 || c === 0x69 || c === 0x72) stringLine(len);
            else logLine(0xf8, 0x00c43324);
          }
        } while ((cl(0, 0x00974730, FS) & 0xff) === 0);
      }
      cl(0, 0x00975390, FS);
      m.w32(LOADED, lang());
      m.w32(FS, VT_FILE_STREAM);
      cl(0, 0x00975390, FS);
      m.w32(FS, VT_DATA_STREAM);
      finish();
      return 1;
    } finally { R.sp = E; }
  }

  const PORTS = {
    0x008ef950: R => loadConfig(R),
    0x008ef780: R => { eventsReset(R); },
    0x008ef6d0: (R, p) => eventNew(R, p),
    0x008ea0c0: (R, p) => textNew(R, p),
    0x008ef420: (R, p) => { textFree(R, p); },
    0x008ef400: (R, a, q) => { textDelete(R, a, q); },
    0x004f93f0: (R, a, p) => textAppend(R, a, p),
    0x004f94a0: (R, a, n, clear) => { textResize(R, a, n, clear); },
    0x00458d10: (R, a, i, del, keep) => { textRemove(R, a, i, del, keep); },
    0x0050b1d0: (R, pp, i) => unitAt(R, pp, i),
    0x00979ab0: (R, _, c) => isWs(c),
    0x0097a0f0: (R, s) => toNumber(R, s),
    0x0097bde0: (R, s, w) => assignW(R, s, w),
    0x009747d0: (R, s) => nextChar(R, s),
    0x009754e0: (R, s, str) => { readLine(R, s, str); },
    // string heaps (leg K rows; the code is src/core/string-alloc.js's)
    0x009c5710: (R, p) => SA.poolBase(R.m, p),
    0x009c6220: (R, b, next, units) => SA.newBlock(R.m, b, next, units),
    0x009c6690: (R, b) => { SA.TIDY[0x009c6690](R.m, b); },
    // other legs' callees
    0x00401230: (R, o) => R.m.u32(u32(o + 4)),
    0x007ffc20: (R, a, del, free) => { arrayClear(R, a, del, free); },
    0x0097ba10: (R, pp, c) => appendUnit(R, pp, c),
    0x0097bb50: (R, s, c) => appendChar(R, s, c),
    0x009797b0: (R, _, d, s, n) => widen(R, d, s, n),
    0x0097a7e0: (R, s, t) => equals(R, s, t),
  };

  const api = { PORTS, loadConfig, toNumber, readLine, wcstol10, swscanfHex };
  if (node && module.exports) module.exports = api;
  else root.CMGameEventsCfg = api;
})(this);
