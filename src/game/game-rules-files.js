// W1-J4: the competition files of load_rule_groups (007b0730): the load of
// one competition (007aa150, called once per competition) and the
// manager pass after the loop (007f9e00), with what they run, ported from
// cm0304.exe 4.1.5. Each call is a step of its own with a snapshot pair on
// save 222, so each is compared whole (src/test/game-dbj4.test.js), and
// the functions under it call by call in the sampled traces
// (tools/game-oracle/w1j4_trace.py).
//
// A port is fn(R, ecx, ...stack arguments), as in game-rt.js. `E` is the
// port's entry esp (R.sp when it is called: the return-address slot) and
// `S` its esp after the prologue; callees are entered with R.sp at the
// original's esp for that call (`at` / `vat` of game-rules-base.js), so
// stack locals whose address is passed sit where the original keeps them.
// SEH frames are not written (the stack below the caller's arguments and
// the thread block are not compared).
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

  const RD_U8 = 0x009741a0, RD_U16 = 0x009741b0, RD_U16B = 0x009741e0;
  const REALLOC = 0x00401050, HEAP = 0x00eecc70, FREE = 0x009740b0;
  const LOG_ERROR = 0x00981500;
  const lowByte = (eax, b) => u32((eax & ~0xff) | (b & 0xff));
  // W1-DS (docs/game-heap.md 37): the register shadow R.regs (game-
  // stream.js): a saved register's slot is written when its value is
  // known; `withRegs` gives a callee the registers this port holds.
  function save(R, a, r) {
    const v = R.regs ? R.regs[r] : undefined;
    if (v !== undefined && v !== null) R.m.w32(u32(a), v);
  }
  function withRegs(R, v, f) {
    const old = R.regs;
    R.regs = Object.assign({}, old, v);
    try { return f(); } finally { R.regs = old; }
  }
  // The entry esp to model a frame from, as game-stream.js `entry`: E
  // itself when the caller pushed these stack arguments where the original
  // has them (E + 4, E + 8, ...); else a frame just below E with the
  // arguments written there (docs/game-heap.md 43).
  function keyFrame(R, E, ...args) {
    let ok = true;
    for (let i = 0; i < args.length && ok; i++) ok = R.m.u32(u32(E + 4 + 4 * i)) === u32(args[i]);
    if (ok) return u32(E);
    const F = u32(E - 4 * args.length - 4);
    for (let i = 0; i < args.length; i++) R.m.w32(u32(F + 4 + 4 * i), args[i]);
    return F;
  }

  // -- small containers -------------------------------------------------------------
  // 00450d90 (pointer array {+4 data, +8 i16 count, +0xc i16 capacity};
  // value, index, flag): an index below the count goes to 004fd6d0 (same
  // arguments). Else, at or past the capacity, the capacity grows by 50
  // until it is past the index (signed 16-bit), the data is reallocated
  // (00401050 on the heap object 00eecc70) and the new slots from the old
  // count on are zeroed. The value is stored at the index and the count
  // becomes index + 1. Returns the value (eax).
  def(0x00450d90, 3, 'u32', (R, t, v, idx, flag) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    // W1-DS: ebp, esi saved; the call of 004fd6d0 (return 00450db0) with
    // ebp = idx, esi = t
    save(R, E - 4, 'ebp'); save(R, E - 8, 'esi');
    if (i16(idx) < i16(m.u16(u32(t + 8)))) {
      m.w32(u32(E - 0x18), 0x00450db0);
      return withRegs(R, { ebp: u32(idx), esi: t }, () => at(R, u32(E - 0x18), 0x004fd6d0, t, v, idx, flag));
    }
    if (i16(idx) >= i16(m.u16(u32(t + 0xc)))) {
      let dx = m.u16(u32(t + 0xc));
      do dx = (dx + 0x32) & 0xffff; while (i16(idx) >= i16(dx));
      const cap = i16(dx);
      m.w16(u32(t + 0xc), dx);
      const p = u32(at(R, u32(E - 0x1c), REALLOC, HEAP, m.u32(u32(t + 4)), u32(cap * 4)));
      const n = i16(m.u16(u32(t + 8)));
      m.w32(u32(t + 4), p);
      if (cap - n) m.fill(u32(p + n * 4), u32((cap - n) * 4), 0);
    }
    m.w32(u32(m.u32(u32(t + 4)) + i16(idx) * 4), v);
    m.w16(u32(t + 8), (idx + 1) & 0xffff);
    return u32(v);
  });
  // 004fd6d0 (the same array; value, index, flag): an index below the
  // count: when the flag byte is set the old slot is released first (vf
  // +0x28 with the slot's address), then the value stored; returns the
  // data pointer. Else the array grows to index + 1 (00401050), the slots
  // from the old count on zeroed, the value stored, the count set; returns
  // the value.
  def(0x004fd6d0, 3, 'u32', (R, t, v, idx, flag) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    // W1-DS: ebp, esi saved; vf +0x28 (return 004fd6f7) with ebp = idx,
    // esi = t (005024d0 saves esi and the caller's edi)
    save(R, E - 4, 'ebp'); save(R, E - 8, 'esi');
    if (i16(idx) < i16(m.u16(u32(t + 8)))) {
      if (flag & 0xff) {
        m.w32(u32(E - 0x10), 0x004fd6f7);
        withRegs(R, { ebp: u32(idx), esi: t }, () => vat(R, u32(E - 0x10), t, 0x28, u32(m.u32(u32(t + 4)) + i16(idx) * 4)));
      }
      const d = m.u32(u32(t + 4));
      m.w32(u32(d + i16(idx) * 4), v);
      return d;
    }
    const nb = (idx + 1) & 0xffff, n2 = i16(nb);
    const p = u32(at(R, u32(E - 0x1c), REALLOC, HEAP, m.u32(u32(t + 4)), u32(n2 * 4)));
    const n = i16(m.u16(u32(t + 8)));
    m.w32(u32(t + 4), p);
    if (n2 - n) m.fill(u32(p + n * 4), u32((n2 - n) * 4), 0);
    m.w32(u32(p + i16(idx) * 4), v);
    m.w16(u32(t + 8), nb);
    return u32(v);
  });
  // 005024d0 (slot address): an object in the slot is destroyed (0066e100),
  // freed and the slot cleared. eax is not set on the empty path.
  def(0x005024d0, 1, null, (R, ecx, slot) => {
    const m = R.m, E = R.sp;
    save(R, E - 4, 'esi'); save(R, E - 8, 'edi');      // W1-DS
    const o = m.u32(u32(slot));
    if (!o) return 0;
    at(R, u32(E - 0xc), 0x0066e100, o);
    const r = at(R, u32(E - 0x10), FREE, null, o);
    m.w32(u32(slot), 0);
    return r;
  });
  // 00964700 (slot address): the block in the slot, if any, freed (the
  // slot keeps its value).
  def(0x00964700, 1, null, (R, ecx, slot) => {
    const o = R.m.u32(u32(slot));
    if (!o) return 0;
    return at(R, u32(R.sp - 8), FREE, null, o);
  });
  // 006179c0 (key holder {+4 key pointer}; candidate pointer): 1 when the
  // two pointed-to words are equal, else 0.
  def(0x006179c0, 1, 'u32', (R, t, p) => (R.m.u32(u32(p)) === R.m.u32(R.m.u32(u32(t + 4))) ? 1 : 0));
  // 004cbf10 (pointer array {+4 data, +8 i8 count, +0xc i8 capacity};
  // value): full arrays grow by 10 (00401050); the value is appended.
  // Returns the new count minus 1 (from the count byte, zero-extended).
  def(0x004cbf10, 1, 'u32', (R, t, v) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    let cap = m.u8(u32(t + 0xc));
    if (m.u8(u32(t + 8)) === cap) {
      cap = (cap + 10) & 0xff;
      m.w8(u32(t + 0xc), cap);
      m.w32(u32(t + 4), at(R, u32(E - 0x10), REALLOC, HEAP, m.u32(u32(t + 4)), u32(i8(cap) * 4)));
    }
    m.w32(u32(m.u32(u32(t + 4)) + i8(m.u8(u32(t + 8))) * 4), v);
    const n = (m.u8(u32(t + 8)) + 1) & 0xff;
    m.w8(u32(t + 8), n);
    return u32(n - 1);
  });

  // -- the competition's own reads -----------------------------------------------------
  // 007a6190 RULE_GROUP_SETTINGS vf2 (stream): u8 +6, u16 +8, u8 +0xc; false
  // at the first read that fails. al only (the high bytes are the reads').
  def(0x007a6190, 1, 'u8', (R, t, s) => {
    const E = R.sp;
    t = u32(t); s = u32(s);
    let r = at(R, u32(E - 0x10), RD_U8, s, u32(t + 6));
    if ((r & 0xff) === 0) return lowByte(r, 0);
    r = at(R, u32(E - 0x10), RD_U16B, s, u32(t + 8));
    if ((r & 0xff) === 0) return lowByte(r, 0);
    r = at(R, u32(E - 0x10), RD_U8, s, u32(t + 0xc));
    return lowByte(r, (r & 0xff) ? 1 : 0);
  });
  // 007a8340 T_STREAM_ARRAY<COMP_TO_SETUP> vf2 (this {+4 the array};
  // stream): a u16 count read into the stream argument's own slot; that
  // many (signed) records read into a local COMP_TO_SETUP (vftable 00c1ebfc
  // at E-0x18, word +4, byte +8; its vf +8) and appended by value (vf +4 of
  // the array: the 12 bytes pushed, the byte's slot keeping the stack's
  // high bytes). A record that fails: false. Else true.
  def(0x007a8340, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, S = u32(E - 0x28);
    t = u32(t); s = u32(s);
    const L = u32(E - 0x18);
    m.w32(L, 0x00c1ebfc);
    at(R, u32(S - 8), RD_U16, s, u32(E + 4));
    for (let k = 0; i16(k) < i16(m.u16(u32(E + 4))); k = (k + 1) & 0xffff) {
      if ((vat(R, u32(S - 8), L, 8, s) & 0xff) === 0) return 0;
      const hi = m.u32(u32(S - 4)) & ~0xff;
      vat(R, u32(S - 0x10), m.u32(u32(t + 4)), 4, 0x00c1ebfc, m.u32(u32(E - 0x14)), u32(hi | m.u8(u32(E - 0x10))));
    }
    return 1;
  });

  // -- 007aa150: one competition's load ----------------------------------------------
  // (competition; stream, a word passed on to the stages, unused). A local
  // pair at E-0x2c: an array reader (vftable 00c1ed40) of the competition's
  // COMP_TO_SETUP array at +0x30, and a text at E-0x24 (0097ac30). When the
  // byte +0x14 is set the discipline and fixture rules are created first
  // (007a6c40, 007a9f00). Then: u8 +0x15, the text (its vf +8), before
  // version 3 (u16 at 00d24740) a byte read into the stream argument's own
  // slot and dropped, u16 +0x3c, the settings at +0x28 (vf +8), u8 +0x3f,
  // the three dates +0x40, +0x48, +0x50 (vf +0x10), the array reader (vf +8).
  // Each stage (count: i8 +8; the competition's vf +0x24 with the index)
  // gets vf +0xf8 with the second argument. The settings' +0x4c, if set,
  // gets 00808d50 with the u16 +0x3c; the settings' +0x50, if set, reads
  // itself (vf +0x20), and false from it ends the load false. The text is
  // destroyed (0097acb0) on both ends; al is the result, the high bytes
  // 0097acb0's.
  def(0x007aa150, 3, 'u8', (R, c, s, w) => {
    const m = R.m, E = R.sp, S = u32(E - 0x3c);
    c = u32(c);
    const RDR = u32(E - 0x2c), TXT = u32(E - 0x24);
    m.w32(u32(E - 0x18), 0x00c1ebfc);
    m.w32(RDR, 0x00c1ed40);
    m.w32(u32(E - 0x28), u32(c + 0x30));
    at(R, u32(S - 4), 0x0097ac30, TXT);
    if (m.u8(u32(c + 0x14))) {
      at(R, u32(S - 4), 0x007a6c40, c);
      at(R, u32(S - 4), 0x007a9f00, c);
    }
    s = u32(s);
    at(R, u32(S - 8), RD_U8, s, u32(c + 0x15));
    vat(R, u32(S - 8), TXT, 8, s);
    if (m.u16(0x00d24740) < 3) at(R, u32(S - 8), RD_U8, s, u32(E + 4));
    at(R, u32(S - 8), RD_U16B, s, u32(c + 0x3c));
    vat(R, u32(S - 8), m.u32(u32(c + 0x28)), 8, s);
    at(R, u32(S - 8), RD_U8, s, u32(c + 0x3f));
    vat(R, u32(S - 8), u32(c + 0x40), 0x10, s);
    vat(R, u32(S - 8), u32(c + 0x48), 0x10, s);
    vat(R, u32(S - 8), u32(c + 0x50), 0x10, s);
    vat(R, u32(S - 8), RDR, 8, s);
    if (i8(m.u8(u32(c + 8))) > 0) {
      let i = 0;
      do {
        const st = vat(R, u32(S - 8), c, 0x24, i);
        vat(R, u32(S - 8), u32(st), 0xf8, u32(w));
        i = u32(i + 1);
      } while (i16(i) < i8(m.u8(u32(c + 8))));
    }
    let set = m.u32(u32(c + 0x28));
    const x = m.u32(u32(set + 0x4c));
    if (x) at(R, u32(S - 8), 0x00808d50, x, m.u16(u32(c + 0x3c)));
    set = m.u32(u32(c + 0x28));
    const y = m.u32(u32(set + 0x50));
    if (y && (vat(R, u32(S - 8), y, 0x20, s) & 0xff) === 0) {
      return lowByte(at(R, u32(S - 4), 0x0097acb0, TXT), 0);
    }
    return lowByte(at(R, u32(S - 4), 0x0097acb0, TXT), 1);
  });

  // -- 007f9e00: the manager pass after the competition loop -------------------------
  // (array this {+8 byte tag; vf +4 append}): the rule-group manager
  // (009824d0 with the u8 at 00d0d30c); for each of its competitions (i8
  // count +0x14, vf +0x24 of the list at +0xc with the index) whose byte
  // +0x14 is set, each item of its settings' list (settings +0x28: list at
  // +0x34, i8 count +0x3c, vf +0x24 with the index) gets the competition
  // at +4 and this's tag byte at +0, and is appended to this (vf +4); a
  // missing item writes an error line (00981500). The two loop indexes are
  // bytes in dword stack slots (E-0xc, E-8) passed whole, the high bytes
  // what the stack held. eax: the last index byte over the high bytes of
  // the last word loaded into it (the manager, a competition or its
  // settings).
  def(0x007f9e00, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp, S2 = u32(E - 0x1c);
    t = u32(t);
    m.w32(u32(E - 0x14), m.u8(0x00d0d30c));
    const g = u32(at(R, u32(E - 0x18), 0x009824d0, null, m.u8(0x00d0d30c)));
    m.w32(u32(E - 4), g);
    m.w8(u32(E - 0xc), 0);
    if (i8(m.u8(u32(g + 0x14))) <= 0) return g;
    let eax;
    do {
      const c = u32(vat(R, u32(S2 - 8), u32(g + 0xc), 0x24, m.u32(u32(E - 0xc))));
      eax = c;
      if (m.u8(u32(c + 0x14))) {
        let set = m.u32(u32(c + 0x28));
        eax = set;
        m.w8(u32(E - 8), 0);
        if (i8(m.u8(u32(set + 0x3c))) > 0) {
          let j = 0;
          do {
            const it = u32(vat(R, u32(S2 - 8), u32(set + 0x34), 0x24, m.u32(u32(E - 8))));
            if (it === 0) at(R, u32(S2 - 0x10), LOG_ERROR, null, 1, 0x00c27954, 0);
            else {
              m.w32(u32(it + 4), c);
              m.w8(it, m.u8(u32(t + 8)));
              vat(R, u32(S2 - 8), t, 4, it);
            }
            set = m.u32(u32(c + 0x28));
            eax = set;
            j = (j + 1) & 0xff;
            m.w8(u32(E - 8), j);
          } while (i8(j) < i8(m.u8(u32(set + 0x3c))));
        }
      }
      const i = (m.u8(u32(E - 0xc)) + 1) & 0xff;
      eax = lowByte(eax, i);
      m.w8(u32(E - 0xc), i);
    } while (i8(m.u8(u32(E - 0xc))) < i8(m.u8(u32(m.u32(u32(E - 4)) + 0x14))));
    return eax;
  });

  // -- discipline and fixture rules (created when the competition's byte +0x14 is set) --
  // 007fcd90 DISCIPLINE_RULES constructor (0x20 bytes): a byte list at +0xc
  // (vftable 00adb898, +0x10 0, +0x14 0) given capacity 1 (its vf +4);
  // +0, +4, +8 cleared; +9, +0x1b, +0x1d = 3; +0x18 = 1; +0x19, +0x1a, +0x1c = 0.
  def(0x007fcd90, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x18);
    t = u32(t);
    m.w32(u32(t + 0xc), 0x00adb898);
    m.w32(u32(t + 0x10), 0);
    m.w8(u32(t + 0x14), 0);
    m.w32(u32(t + 4), 0);
    m.w8(t, 0);
    m.w8(u32(t + 8), 0);
    vat(R, u32(S - 8), u32(t + 0xc), 4, 1);
    m.w8(u32(t + 9), 3); m.w8(u32(t + 0x1b), 3); m.w8(u32(t + 0x1d), 3);
    m.w8(u32(t + 0x19), 0); m.w8(u32(t + 0x1a), 0); m.w8(u32(t + 0x1c), 0);
    m.w8(u32(t + 0x18), 1);
    return t;
  });
  // 007fcc00 (cdecl: rules, two bytes, then a list of words ending in a
  // byte 0xff): the byte list at +0xc reset (vf +0x18 with 1, 1); +8, +9 =
  // the two bytes; each word appended (vf +4). The loop keeps the next
  // byte in the low byte of the first list word's slot (the caller's
  // stack) and passes that whole word.
  def(0x007fcc00, 3, null, (R, ecx, rules) => {
    const m = R.m, E = R.sp;
    rules = u32(rules);
    const L = u32(rules + 0xc);
    vat(R, u32(E - 0x14), L, 0x18, 1, 1);
    m.w8(u32(rules + 8), m.u8(u32(E + 8)));
    m.w8(u32(rules + 9), m.u8(u32(E + 0xc)));
    let r = 0;
    if (m.u8(u32(E + 0x10)) !== 0xff) {
      let p = u32(E + 0x10);
      for (;;) {
        r = vat(R, u32(E - 0x10), L, 4, m.u32(u32(E + 0x10)));
        const b = m.u8(u32(p + 4));
        p = u32(p + 4);
        m.w8(u32(E + 0x10), b);
        if (b === 0xff) break;
      }
    }
    return r;
  });
  const twoBytes = o => (R, t, a, b) => { R.m.w8(u32(t + o), a); R.m.w8(u32(t + o + 1), b); return 0; };
  def(0x007fcc50, 2, null, twoBytes(0x18));
  def(0x007fcc70, 2, null, twoBytes(0x1a));
  def(0x007fcc90, 2, null, twoBytes(0x1c));
  // the per-group discipline set-ups (cdecl: index, rules): the list
  // (007fcc00 with 0, n, 1), then the three byte pairs
  const discSetup = (n, c50, c90, c70) => (R, ecx, i, rules) => {
    const E = R.sp;
    rules = u32(rules);
    at(R, u32(E - 0x1c), 0x007fcc00, null, rules, 0, n, 1, 0xffffffff);
    at(R, u32(E - 0x10), 0x007fcc50, rules, c50[0], c50[1]);
    at(R, u32(E - 0x10), 0x007fcc90, rules, c90[0], c90[1]);
    at(R, u32(E - 0x10), 0x007fcc70, rules, c70[0], c70[1]);
    return 0;
  };
  def(0x008a9b20, 2, null, discSetup(6, [1, 0], [0, 3], [0, 3]));
  // W1-Z1: 00890690 (the discipline set-up of one nation, reached on one
  // other save only): the list 10, then 1, 0 / 0, 3 / 0, 3
  def(0x00890690, 2, null, discSetup(10, [1, 0], [0, 3], [0, 3]));
  def(0x00880070, 2, null, discSetup(2, [1, 0], [0, 3], [0, 3]));
  def(0x0089cd10, 2, null, discSetup(6, [1, 0], [0, 0], [0, 0]));
  // 00889fe0 (index, rules): index byte 0: list 0x14, +0x1a/+0x1b = 4, 2,
  // +0x1c/+0x1d = 0, 2; else list 6, 4, 0 and 0, 0. Then +0x18/+0x19 = 1, 0.
  def(0x00889fe0, 2, null, (R, ecx, i, rules) => {
    const E = R.sp;
    rules = u32(rules);
    const z = (i & 0xff) === 0;
    at(R, u32(E - 0x1c), 0x007fcc00, null, rules, 0, z ? 0x14 : 6, 1, 0xffffffff);
    at(R, u32(E - 0x10), 0x007fcc70, rules, 4, z ? 2 : 0);
    at(R, u32(E - 0x10), 0x007fcc90, rules, 0, z ? 2 : 0);
    at(R, u32(E - 0x10), 0x007fcc50, rules, 1, 0);
    return 0;
  });
  // The rules' error path when a group has no set-up function: two texts
  // built by value on the stack (0097cd70) and 00989390 (not reached on
  // save 222).
  function noSetup(R, S, a, b) {
    at(R, u32(S - 0x14), 0x0097cd70, u32(S - 0xc), a);
    at(R, u32(S - 0x20), 0x0097cd70, u32(S - 0x18), b);
    at(R, u32(S - 0x1c), 0x00989390, null);
  }
  // 007a6c40 RULE_GROUP::create_discipline_rules (competition): for each
  // index below the settings' i8 +0x3c (a byte in the dword at E-0x18,
  // passed whole), a new DISCIPLINE_RULES (007fcd90) is set up by the
  // group's function (007a6020 with the suffix at 00c1eef4; cdecl: the
  // index word, the rules) and added to the settings' list at +0x34 (vf
  // +0xc: rules, index word, 1). Returns the settings pointer.
  def(0x007a6c40, 0, null, (R, c) => {
    const m = R.m, E = R.sp, S = u32(E - 0x28);
    c = u32(c);
    let set = m.u32(u32(c + 0x28));
    m.w8(u32(E - 0x18), 0);
    for (let k = 0; i8(k) < i8(m.u8(u32(set + 0x3c)));) {
      const o = u32(at(R, u32(S - 8), 0x009740c0, null, 0x20));
      m.w32(u32(E - 0x14), o);
      const rules = o ? u32(at(R, u32(S - 4), 0x007fcd90, o)) : 0;
      const fn = u32(at(R, u32(S - 8), 0x007a6020, c, 0x00c1eef4));
      const w = m.u32(u32(E - 0x18));
      if (fn) at(R, u32(S - 0xc), fn, null, w, rules);
      else noSetup(R, S, 0x00c1eeb8, 0x00c1ee88);
      set = m.u32(u32(c + 0x28));
      vat(R, u32(S - 0x10), u32(set + 0x34), 0xc, rules, w, 1);
      set = m.u32(u32(c + 0x28));
      k = (m.u8(u32(E - 0x18)) + 1) & 0xff;
      m.w8(u32(E - 0x18), k);
    }
    return set;
  });
  // 007a9f00 RULE_GROUP::create_fixture_rules (competition): for each
  // index below the settings' i8 +0x48, a new 0x24-byte FIXTURE_RULES
  // (index at +0, +3 = 0xff, lists at +4 (00c1ec90) and +0x10 (00c1f000))
  // is set up by the group's function (007a6020 with 00c1f11c), finished
  // (007fe0b0) and added to the settings' list at +0x40 (vf +0xc).
  def(0x007a9f00, 0, null, (R, c) => {
    const m = R.m, E = R.sp, S = u32(E - 0x28);
    c = u32(c);
    let set = m.u32(u32(c + 0x28));
    m.w8(u32(E - 0x18), 0);
    let eax = set;
    for (let k = 0; i8(k) < i8(m.u8(u32(set + 0x48)));) {
      const o = u32(at(R, u32(S - 8), 0x009740c0, null, 0x24));
      if (o) {
        m.w32(u32(o + 4), 0x00c1ec90);
        m.w32(u32(o + 8), 0);
        m.w8(u32(o + 0xc), 0);
        m.w32(u32(o + 0x14), 0);
        m.w8(u32(o + 0x18), 0);
        m.w32(u32(o + 0x10), 0x00c1f000);
        m.w8(o, m.u8(u32(E - 0x18)));
        m.w8(u32(o + 1), 0);
        m.w8(u32(o + 2), 0);
        m.w8(u32(o + 3), 0xff);
        m.w32(u32(o + 0x1c), 0);
        m.w8(u32(o + 0x20), 0);
        m.w8(u32(o + 0x21), 0);
      }
      const fn = u32(at(R, u32(S - 8), 0x007a6020, c, 0x00c1f11c));
      const w = m.u32(u32(E - 0x18));
      if (fn) at(R, u32(S - 0xc), fn, null, w, o);
      else noSetup(R, S, 0x00c1f0e4, 0x00c1f0b8);
      at(R, u32(S - 4), 0x007fe0b0, o);
      set = m.u32(u32(c + 0x28));
      eax = vat(R, u32(S - 0x10), u32(set + 0x40), 0xc, o, w, 1);
      k = (m.u8(u32(E - 0x18)) + 1) & 0xff;
      m.w8(u32(E - 0x18), k);
      eax = lowByte(eax, k);
      set = m.u32(u32(c + 0x28));
    }
    return eax;
  });
  // 00434a50 constructor (0x10 bytes; vftable 00add4f4): +4 0, +8 0, its
  // vf at 00add50c called with 1, 1, +0xc 0.
  def(0x00434a50, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x18);
    t = u32(t);
    m.w32(u32(t + 4), 0);
    m.w8(u32(t + 8), 0);
    m.w32(t, 0x00add4f4);
    at(R, u32(S - 0xc), m.u32(0x00add50c), t, 1, 1);
    m.w8(u32(t + 0xc), 0);
    return t;
  });
  // 007fcef0 (cdecl: year): the year at 00d556e8 (u16), its date record
  // (007cee40 into a local at E-8): the words +6 and +4 to 00d556f2 and
  // 00d556f0.
  def(0x007fcef0, 1, null, (R, ecx, year) => {
    const m = R.m, E = R.sp;
    m.w16(0x00d556e8, year & 0xffff);
    const d = u32(at(R, u32(E - 0x14), 0x007cee40, null, u32(E - 8), year));
    m.w16(0x00d556f2, m.u16(u32(d + 6)));
    m.w16(0x00d556f0, m.u16(u32(d + 4)));
    return d;
  });
  // 0089d180 (cdecl: index, rules): 007fcef0 with 2000, then a new 00434a50
  // object at the rules' +0x1c.
  def(0x0089d180, 2, null, (R, ecx, i, rules) => {
    const m = R.m, E = R.sp;
    at(R, u32(E - 8), 0x007fcef0, null, 0x7d0);
    const o = u32(at(R, u32(E - 0xc), 0x009740c0, null, 0x10));
    if (!o) return 0;
    const r = u32(at(R, u32(E - 4), 0x00434a50, o));
    if (r) m.w32(u32(u32(rules) + 0x1c), r);
    return r;
  });
  // 0088d410 (cdecl: index byte, rules): a new 00434a50 object; index 0:
  // its +0xc = 1 and the rules' +1 = 0; 1 or 2: rules' +1 = 1; else 0;
  // index 4 also adds (0x11, 2) to the object (00774720 with -1). The
  // rules' +0x1c = the object and +0x21 |= 1.
  // W1-Z1: 00892690 (one nation's fixture rules, reached on one other save
  // only; index, rules): a new 0x10-byte object (00434a50); index byte 2
  // sets its +0xc; rules +0x1c = it, +1 = 1, +0x21 |= 1.
  def(0x00892690, 2, null, (R, ecx, i, rules) => {
    const m = R.m, E = R.sp;
    const o = u32(at(R, u32(E - 8), 0x009740c0, null, 0x10));
    if (!o) return 0;
    const ob = u32(at(R, u32(E - 4), 0x00434a50, o));
    if (!ob) return 0;
    if ((i & 0xff) === 2) m.w8(u32(ob + 0xc), 1);
    rules = u32(rules);
    m.w32(u32(rules + 0x1c), ob);
    m.w8(u32(rules + 1), 1);
    m.w8(u32(rules + 0x21), m.u8(u32(rules + 0x21)) | 1);
    return 0;
  });
  def(0x0088d410, 2, null, (R, ecx, i, rules) => {
    const m = R.m, E = R.sp;
    const o = u32(at(R, u32(E - 8), 0x009740c0, null, 0x10));
    if (!o) return 0;
    const ob = u32(at(R, u32(E - 8), 0x00434a50, o));
    if (!ob) return 0;
    const al = i & 0xff;
    rules = u32(rules);
    if (al === 0) { m.w8(u32(ob + 0xc), 1); m.w8(u32(rules + 1), 0); }
    else m.w8(u32(rules + 1), al === 1 || al === 2 ? 1 : 0);
    if (al === 4) at(R, u32(E - 0x18), 0x00774720, ob, 0x11, 2, 0xffffffff);
    m.w32(u32(rules + 0x1c), ob);
    m.w8(u32(rules + 0x21), m.u8(u32(rules + 0x21)) | 1);
    return 0;
  });
  // 00774720 (list; three words): a new 8-byte record {byte a, byte c,
  // word b} appended (vf +4).
  def(0x00774720, 3, null, (R, t, a, b, c) => {
    const m = R.m, E = R.sp;
    const o = u32(at(R, u32(E - 0xc), 0x009740c0, null, 8));
    if (!o) return 0;
    m.w8(o, 0); m.w8(u32(o + 1), 0); m.w32(u32(o + 4), 0);
    m.w8(o, a & 0xff);
    m.w8(u32(o + 1), c & 0xff);
    m.w32(u32(o + 4), b);
    return vat(R, u32(E - 0xc), u32(t), 4, o);
  });

  // 007fe0b0 (FIXTURE_RULES {+0x10 list of dated entries, i8 +0x18 count,
  // +0x1c object, +0x20 flag}): the game's year (u16 at 00d54f9e) to
  // 00d556e8 and its date record's words to 00d556f2 / 00d556f0 (as
  // 007fcef0; the record built at E-0x14, whose first word is then set to
  // 00ab53bc); edi = 00975ee0 of the game date 00d54f98 against 00d556ec.
  // Of the entries with bit 0x20 of byte +5 the one picked is: the first;
  // then, with p the picked one's i16 +2: when edi > p an entry with p <
  // +2 <= edi; when edi < p an entry whose +2 is <= edi, or above p. With one
  // picked: a word at its +8 makes sure of the object at +0x1c (00434a50)
  // and passes the word to it (00774b20); none destroys and frees the
  // object. The flag +0x20 = bit 1 of its byte +5. With the flag and the
  // object, every club (container at 00d54edc) whose team (vf +0x34) is
  // fit (vf +0x1c with 1) and whose rules (007b5970) are these gets a new
  // 0x14 record (007fe040, 0075ae90). The index byte of the first loop
  // lives in the dword at E-0x18 (passed whole). Paths not taken on save
  // 222 call functions not ported (they throw).
  def(0x007fe0b0, 0, null, (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x2c);
    t = u32(t);
    const year = m.u16(0x00d54f9e);
    m.w16(0x00d556e8, year);
    m.w32(u32(E - 0x1c), t);
    const d = u32(at(R, u32(S - 0xc), 0x007cee40, null, u32(E - 0x14), year));
    m.w16(0x00d556f2, m.u16(u32(d + 6)));
    m.w16(0x00d556f0, m.u16(u32(d + 4)));
    m.w32(u32(E - 0x14), 0x00ab53bc);
    const edi = at(R, u32(S - 8), 0x00975ee0, 0x00d54f98, 0x00d556ec) | 0;
    let pick = 0;
    m.w8(u32(E - 0x18), 0);
    if (i8(m.u8(u32(t + 0x18))) > 0) {
      let k = 0;
      do {
        const e = u32(vat(R, u32(S - 8), u32(t + 0x10), 0x24, m.u32(u32(E - 0x18))));
        if (m.u8(u32(e + 5)) & 0x20) {
          if (!pick) pick = e;
          else {
            const p = i16(m.u16(u32(pick + 2))), q = i16(m.u16(u32(e + 2)));
            if (edi > p) { if (q > p && q <= edi) pick = e; }
            else if (edi < p) { if (q <= edi || q > p) pick = e; }
          }
        }
        k = (k + 1) & 0xff;
        m.w8(u32(E - 0x18), k);
      } while (i8(k) < i8(m.u8(u32(t + 0x18))));
    }
    if (pick) {
      if (m.u32(u32(pick + 8))) {
        if (!m.u32(u32(t + 0x1c))) {
          const o = u32(at(R, u32(S - 8), 0x009740c0, null, 0x10));
          m.w32(u32(E - 0x18), o);
          m.w32(u32(t + 0x1c), o ? u32(at(R, u32(S - 4), 0x00434a50, o)) : 0);
        }
        const x = m.u32(u32(t + 0x1c));
        if (x) at(R, u32(S - 8), 0x00774b20, x, m.u32(u32(pick + 8)));
      } else {
        const x = m.u32(u32(t + 0x1c));
        if (x) {
          at(R, u32(S - 4), 0x004349a0, x);
          at(R, u32(S - 8), 0x009740b0, null, x);
        }
        m.w32(u32(t + 0x1c), 0);
      }
      m.w8(u32(t + 0x20), (m.u8(u32(pick + 5)) >>> 1) & 1);
    }
    if (m.u8(u32(t + 0x20)) && m.u32(u32(t + 0x1c))) {
      const n = () => m.u32(u32(m.u32(m.u32(0x00d54edc)) + 8)) | 0;
      for (let i = 0; i < n(); i++) {
        const cc = m.u32(0x00d54edc), base = m.u32(cc);
        let club;
        if (i < (m.u32(u32(cc + 0x14)) | 0)) club = vat(R, u32(S - 8), u32(cc + 0xc), 0x24, i);
        else club = vat(R, u32(S - 8), base, 0x24, i);
        club = u32(club);
        const team = u32(vat(R, u32(S - 4), club, 0x34));
        if (!team || !(vat(R, u32(S - 8), team, 0x1c, 1) & 0xff)) continue;
        if (u32(at(R, u32(S - 8), 0x007b5970, team, 0xffffffff)) !== m.u32(u32(E - 0x1c))) continue;
        const o = u32(at(R, u32(S - 8), 0x009740c0, null, 0x14));
        m.w32(u32(E - 0x18), o);
        const rec = o ? u32(at(R, u32(S - 8), 0x007fe040, o, club)) : 0;
        at(R, u32(S - 8), 0x0075ae90, club, rec);
      }
    }
    return 0;
  });

  // -- competition statistics -----------------------------------------------------------
  const RD_U32 = 0x00974210, DB = 0x00d54ec8;
  // 007bd110 / 007bd0a0 (this unused; out, stream): a database reference
  // read (0073bf10 / 00741360 on the database) into the stream argument's
  // own slot; then [out] = the object's id (+8), or -1 for none. al: the
  // read's result when it fails, else 1 over the id's high bytes.
  const idRef = reader => (R, t, out, s) => {
    const m = R.m, E = R.sp;
    const r = at(R, u32(E - 0xc), reader, DB, u32(E + 8), s);
    if ((r & 0xff) === 0) return r;
    const o = m.u32(u32(E + 8));
    const id = o ? m.u32(u32(o + 8)) : 0xffffffff;
    m.w32(u32(out), id);
    return lowByte(id, 1);
  };
  def(0x007bd110, 2, 'u8', idRef(0x0073bf10));
  def(0x007bd0a0, 2, 'u8', idRef(0x00741360));
  // 00783550 (stream): the date at +4 (vf +0x10), a reference (0073bbe0,
  // into the stream argument's slot) whose id (or -1) goes to +0xc, the
  // record at +0x10 (007757f0), u8 +0x28, references +0x2c and +0x30
  // (0073bf10), u8 +0x34, u8 +0x35, u32 +0x38. True.
  def(0x00783550, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, S = u32(E - 8);
    t = u32(t); s = u32(s);
    vat(R, u32(S - 8), u32(t + 4), 0x10, s);
    at(R, u32(S - 0xc), 0x0073bbe0, DB, u32(E + 4), s);
    const o = m.u32(u32(E + 4));
    m.w32(u32(t + 0xc), o ? m.u32(u32(o + 8)) : 0xffffffff);
    at(R, u32(S - 8), 0x007757f0, u32(t + 0x10), s);
    at(R, u32(S - 8), RD_U8, s, u32(t + 0x28));
    at(R, u32(S - 0xc), 0x0073bf10, DB, u32(t + 0x2c), s);
    at(R, u32(S - 0xc), 0x0073bf10, DB, u32(t + 0x30), s);
    at(R, u32(S - 8), RD_U8, s, u32(t + 0x34));
    at(R, u32(S - 8), RD_U8, s, u32(t + 0x35));
    return lowByte(at(R, u32(S - 8), RD_U32, s, u32(t + 0x38)), 1);
  });
  // 0054db60 (stream): u32 +0, the dates at +4 and +0xc (vf +0x10). True.
  def(0x0054db60, 1, 'u8', (R, t, s) => {
    const S = u32(R.sp - 8);
    t = u32(t);
    at(R, u32(S - 8), RD_U32, s, t);
    vat(R, u32(S - 8), u32(t + 4), 0x10, s);
    return lowByte(vat(R, u32(S - 8), u32(t + 0xc), 0x10, s), 1);
  });
  // 0074ec60 (two words): the list at +0xc0 gets them (vf +4).
  def(0x0074ec60, 2, 'u32', (R, t, a, b) => vat(R, u32(R.sp - 0x10), u32(t + 0xc0), 4, a, b));
  // 007bd770 (stream): 25 u32 at +0 .. +0x60; false at the first that fails.
  def(0x007bd770, 1, 'u8', (R, t, s) => {
    const S = u32(R.sp - 8);
    t = u32(t);
    let r = 0;
    for (let o = 0; o <= 0x60; o += 4) {
      r = at(R, u32(S - 8), RD_U32, s, u32(t + o));
      if ((r & 0xff) === 0) return lowByte(r, 0);
    }
    return lowByte(r, 1);
  });
  // 007c17c0 (array; stream; its code runs on into 007c17de): a u16 count
  // into a local at E-0xc (the array kept at E-4); that many (signed; the
  // index a dword at E-8) 0x34-byte records with four empty dates (+8,
  // +0x14, +0x20, +0x2c: 00ab53bc, day 0, year 1900) read (007bff20) and
  // appended (vf +4); a failed read ends false. A null new skips the record.
  def(0x007c17c0, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, S = u32(E - 0x1c);
    m.w32(u32(E - 4), t);
    const r = at(R, u32(E - 0x14), RD_U16, s, u32(E - 0xc));
    if ((r & 0xff) === 0) return r;
    m.w32(u32(E - 8), 0);
    if (i16(m.u16(u32(E - 0xc))) <= 0) return 1;
    for (;;) {
      const o = u32(at(R, u32(S - 8), 0x009740c0, null, 0x34));
      if (o) {
        for (const d of [8, 0x14, 0x20, 0x2c]) {
          m.w32(u32(o + d), 0x00ab53bc);
          m.w16(u32(o + d + 6), 0x76c);
          m.w16(u32(o + d + 4), 0);
        }
        if ((at(R, u32(S - 8), 0x007bff20, o, u32(s)) & 0xff) === 0) return 0;
        vat(R, u32(S - 8), m.u32(u32(E - 4)), 4, o);
      }
      const k = u32(m.u32(u32(E - 8)) + 1);
      m.w32(u32(E - 8), k);
      if (!(i16(k) < i16(m.u16(u32(E - 0xc))))) return 1;
    }
  });

  // W1-Z1: 007bff20 (a 0x34-byte record of 007c17c0; stream, reached on
  // other saves only): a database reference at +0 (0073bf10), then two
  // (u16, date) pairs: u16 +4 and the date at +8 (vf +0x10), u16 +0x10 and
  // the date at +0x14; then two more pairs (007bf190) at +0x1c and +0x28.
  // The first read that fails ends it: al 0, or the reference read's own
  // eax. esi = stream, edi = record, ebx = the pair (saved after the
  // reference read).
  const recRegs = (t, s, b) => (b === undefined ? { esi: s, edi: t } : { esi: s, edi: t, ebx: b });
  def(0x007bff20, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, C = u32(E - 0x14);
    t = u32(t); s = u32(s);
    save(R, E - 4, 'esi'); save(R, E - 8, 'edi');
    const call = (ret, b, f) => { m.w32(C, ret); return withRegs(R, recRegs(t, s, b), f); };
    let r = call(0x007bff34, undefined, () => at(R, C, 0x0073bf10, DB, t, s));
    if ((r & 0xff) === 0) return r;
    save(R, E - 0xc, 'ebx');
    for (const [o, r1, r2] of [[4, 0x007bff49, 0x007bff57], [0x10, 0x007bff6e, 0x007bff7c]]) {
      const b = u32(t + o);
      r = call(r1, b, () => at(R, C, RD_U16, s, b));
      if ((r & 0xff) === 0) return lowByte(r, 0);
      r = call(r2, b, () => vat(R, C, u32(b + 4), 0x10, s));
      if ((r & 0xff) === 0) return lowByte(r, 0);
    }
    const b = u32(t + 0x10);
    r = call(0x007bff89, b, () => at(R, C, 0x007bf190, u32(t + 0x1c), s));
    if ((r & 0xff) === 0) return lowByte(r, 0);
    r = call(0x007bff96, b, () => at(R, C, 0x007bf190, u32(t + 0x28), s));
    return lowByte(r, (r & 0xff) ? 1 : 0);
  });
  // 007bf190 (a u16 and a date after it; stream): u16 +0, then the date at
  // +4 (vf +0x10). al: 0 when the u16 read fails (its eax), else the
  // date's result as 0 / 1. esi = this, edi = stream at the calls.
  def(0x007bf190, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, C = u32(E - 0x10);
    t = u32(t); s = u32(s);
    save(R, E - 4, 'esi'); save(R, E - 8, 'edi');
    m.w32(C, 0x007bf1a0);
    const r = withRegs(R, { esi: t, edi: s }, () => at(R, C, RD_U16, s, t));
    if ((r & 0xff) === 0) return r;
    m.w32(C, 0x007bf1b3);
    const r2 = withRegs(R, { esi: t, edi: s }, () => vat(R, C, u32(t + 4), 0x10, s));
    return lowByte(r2, (r2 & 0xff) ? 1 : 0);
  });

  // 007bf480 (record of 22 groups; stream): from version 3 (i32 at
  // 00d24b30) a tag byte is read into the stream argument's own slot: 0xff
  // reads every group, another value only that group; before version 3
  // every group is read. Each group is a fixed run of reads (GROUPS); the
  // first that fails ends false. Kinds: b u8, w u16, d u32, X 009742a0,
  // R an id reference (from version 3 007bd110, before it a u32), A the
  // same with 007bd0a0, T a dated record (from version 3 00783550, before
  // it the record's own vf +8), P 0054db60, Q the date's vf +0x10.
  const GROUPS = [
    'b0 R4', 'w8 Rc w10', 'w14 R18 w1c', 'w20 R24 w28', 'b2d R30 w34 b2c', 'd38 T3c', 'd78 T7c', 'db8 Rbc wc0',
    'Tc4', 'T100', 'P13c R150', 'P154 R168', 'P16c R180', 'P184 R198', 'b19c A1a0 R1a4 w1a8', 'T1b4 b1ac A1b0',
    'b1f0 A1f4 R1f8 w1fc', 'b208 A204 X200 R20c w210', 'b214 A218 R21c w220', 'A228 b225 R22c w230 b224',
    'Q234 T240 A23c', 'Q27c T288 A284',
  ].map(g => g.split(' ').map(x => [x[0], parseInt(x.slice(1), 16)]));
  def(0x007bf480, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, S = u32(E - 0x10);
    t = u32(t); s = u32(s);
    const v3 = (m.u32(0x00d24b30) | 0) >= 3;
    let all = true, tag = 0, r = 0;
    if (v3) {
      r = at(R, u32(S - 8), RD_U8, s, u32(E + 4));
      if ((r & 0xff) === 0) return lowByte(r, 0);
      tag = m.u8(u32(E + 4));
      all = tag === 0xff;
    }
    const rd = (fn, o) => at(R, u32(S - 8), fn, s, u32(t + o));
    for (let g = 0; g < GROUPS.length; g++) {
      if (!all && tag !== g) continue;
      for (const [k, o] of GROUPS[g]) {
        if (k === 'b') r = rd(RD_U8, o);
        else if (k === 'w') r = rd(RD_U16, o);
        else if (k === 'd') r = rd(RD_U32, o);
        else if (k === 'X') r = rd(0x009742a0, o);
        else if (k === 'R' || k === 'A') r = v3 ? at(R, u32(S - 0xc), k === 'R' ? 0x007bd110 : 0x007bd0a0, t, u32(t + o), s) : rd(RD_U32, o);
        else if (k === 'T') r = v3 ? at(R, u32(S - 8), 0x00783550, u32(t + o), s) : vat(R, u32(S - 8), u32(t + o), 8, s);
        else if (k === 'P') r = at(R, u32(S - 8), 0x0054db60, u32(t + o), s);
        else if (k === 'Q') r = vat(R, u32(S - 8), u32(t + o), 0x10, s);
        if ((r & 0xff) === 0) return lowByte(r, 0);
      }
    }
    return lowByte(r, 1);
  });
  // 007c3450 COMP_STATS vf2 (stream): two array readers on the stack (at
  // E-0x14: vftable 00c23df4 over +0x18, its vf +8 called through
  // 00c23dfc; at E-0x1c: 00c23e04 over +8, vf +8), u8 +0x28, before
  // version 3 a u8 into +0x29, then 22 u8 from +0x29, u8 +0x3f, +0x42,
  // +0x43, the two records +0x44 and +0x308 (007bf480), +0x5e0 (007bd770);
  // each set slot of the array at +0x18 from the last down is passed with
  // its address to the object at +4 (0074ec60); from version 3 u32 +0x5cc,
  // the list +0x5d0 (007c17c0) and u16 +0x40. False at the first read that
  // fails.
  def(0x007c3450, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, S = u32(E - 0x24);
    t = u32(t); s = u32(s);
    m.w32(u32(E - 0x14), 0x00c23df4); m.w32(u32(E - 0x10), u32(t + 0x18));
    m.w32(u32(E - 0x1c), 0x00c23e04); m.w32(u32(E - 0x18), u32(t + 8));
    let r = at(R, u32(S - 8), m.u32(0x00c23dfc), u32(E - 0x14), s);
    if ((r & 0xff) === 0) return lowByte(r, 0);
    r = vat(R, u32(S - 8), u32(E - 0x1c), 8, s);
    if ((r & 0xff) === 0) return lowByte(r, 0);
    r = at(R, u32(S - 8), RD_U8, s, u32(t + 0x28));
    if ((r & 0xff) === 0) return lowByte(r, 0);
    const v3 = (m.u32(0x00d24b30) | 0) >= 3;
    if (!v3) at(R, u32(S - 8), RD_U8, s, u32(t + 0x29));
    const S2 = u32(S - 4);
    for (let k = 0; k < 0x16; k++) {
      r = at(R, u32(S2 - 8), RD_U8, s, u32(t + 0x29 + k));
      if ((r & 0xff) === 0) return lowByte(r, 0);
    }
    for (const o of [0x3f, 0x42, 0x43]) {
      r = at(R, u32(S2 - 8), RD_U8, s, u32(t + o));
      if ((r & 0xff) === 0) return lowByte(r, 0);
    }
    for (const [f, o] of [[0x007bf480, 0x44], [0x007bf480, 0x308], [0x007bd770, 0x5e0]]) {
      r = at(R, u32(S2 - 8), f, u32(t + o), s);
      if ((r & 0xff) === 0) return lowByte(r, 0);
    }
    const S3 = u32(S2 - 4);
    for (let i = (m.u16(u32(t + 0x20)) - 1) & 0xffff; i16(i) > -1; i = (i - 1) & 0xffff) {
      const slot = u32(vat(R, u32(S3 - 8), u32(t + 0x18), 0x24, i));
      r = slot;
      if (m.u32(slot)) r = at(R, u32(S3 - 0xc), 0x0074ec60, m.u32(slot), m.u32(u32(t + 4)), slot);
    }
    if (v3) {
      r = at(R, u32(S2 - 8), RD_U32, s, u32(t + 0x5cc));
      if ((r & 0xff) === 0) return lowByte(r, 0);
      r = at(R, u32(S2 - 8), 0x007c17c0, u32(t + 0x5d0), s);
      if ((r & 0xff) === 0) return lowByte(r, 0);
      r = at(R, u32(S2 - 8), RD_U16, s, u32(t + 0x40));
      if ((r & 0xff) === 0) return lowByte(r, 0);
    }
    return lowByte(r, 1);
  });

  // -- cup stages ---------------------------------------------------------------------
  // 007b1db0 (stream): six u8 at +0 .. +5. True.
  def(0x007b1db0, 1, 'u8', (R, t, s) => {
    const S = u32(R.sp - 8);
    let r = 0;
    for (let o = 0; o < 6; o++) r = at(R, u32(S - 8), RD_U8, s, u32(t + o));
    return lowByte(r, 1);
  });
  // 0080f670 constructor of a 0x46-byte cup tie record: words +0, +4, +8,
  // +0xc, +0x14, +0x1a = -1; bytes +2, +0xa, +0x10, +0x12, +0x18 = -1;
  // +0x16, +0x1c, +0x1e .. +0x20 = 0; six 6-byte slots from +0x21: five
  // bytes -1 and a 0. The other bytes are not written.
  def(0x0080f670, 0, 'u32', (R, t) => {
    const m = R.m;
    t = u32(t);
    for (let g = 0; g < 6; g++) {
      for (let k = 0; k < 5; k++) m.w8(u32(t + 0x21 + 6 * g + k), 0xff);
      m.w8(u32(t + 0x26 + 6 * g), 0);
    }
    for (const o of [0, 4, 8, 0xc, 0x14, 0x1a]) m.w16(u32(t + o), 0xffff);
    for (const o of [2, 0xa, 0x10, 0x12, 0x18]) m.w8(u32(t + o), 0xff);
    for (const o of [0x16, 0x1c, 0x1e, 0x1f, 0x20]) m.w8(u32(t + o), 0);
    return t;
  });
  // 008123a0 (tie record; stream): u16 +0, u8 +2, u16 +4, u8 +6, u16 +8,
  // u8 +0xa, u16 +0xc, u8 +0xe; two triples (u8, u16 +2, u8 +4) at +0x12
  // and +0x18, each stopping at its first failed read; u8 +0x1e .. +0x20;
  // three pairs of 007b1db0 at +0x21 / +0x27 (+0xc each); from version 7
  // (i8 at 00d247f4) u8 +0x10. True.
  def(0x008123a0, 1, 'u8', (R, t, s) => {
    const m = R.m, S = u32(R.sp - 0x10);
    t = u32(t);
    const rd = (f, o) => at(R, u32(S - 8), f, s, u32(t + o));
    rd(RD_U16, 0); rd(RD_U8, 2); rd(RD_U16, 4); rd(RD_U8, 6); rd(RD_U16, 8); rd(RD_U8, 0xa); rd(RD_U16, 0xc); rd(RD_U8, 0xe);
    for (const b of [0x12, 0x18]) {
      if ((rd(RD_U8, b) & 0xff) && (rd(RD_U16, b + 2) & 0xff)) rd(RD_U8, b + 4);
    }
    rd(RD_U8, 0x1e); rd(RD_U8, 0x1f);
    let r = rd(RD_U8, 0x20);
    for (let k = 0; k < 3; k++) {
      at(R, u32(S - 8), 0x007b1db0, u32(t + 0x21 + 0xc * k), s);
      r = at(R, u32(S - 8), 0x007b1db0, u32(t + 0x27 + 0xc * k), s);
    }
    if (i8(m.u8(0x00d247f4)) >= 7) r = rd(RD_U8, 0x10);
    return lowByte(r, 1);
  });
  // 00817520 constructor of the cup's 0x48-byte round list holder
  // (vftable 00c28db8; arrays at +0xc, +0x18, +0x24, +0x30, +0x3c; +0xa = -1).
  def(0x00817520, 0, 'u32', (R, t) => {
    const m = R.m;
    t = u32(t);
    m.w32(t, 0x00c28db8);
    m.w32(u32(t + 4), 0); m.w32(u32(t + 0x10), 0); m.w8(u32(t + 0x14), 0);
    m.w32(u32(t + 0xc), 0x00c28cc8);
    m.w32(u32(t + 0x1c), 0); m.w8(u32(t + 0x20), 0);
    m.w32(u32(t + 0x18), 0x00c28cf8);
    m.w32(u32(t + 0x24), 0x00c289b4); m.w32(u32(t + 0x28), 0); m.w16(u32(t + 0x2c), 0);
    m.w32(u32(t + 0x30), 0x00c289e0); m.w32(u32(t + 0x34), 0); m.w16(u32(t + 0x38), 0);
    m.w32(u32(t + 0x40), 0); m.w8(u32(t + 0x44), 0);
    m.w32(u32(t + 0x3c), 0x00c28d28);
    m.w8(u32(t + 0xa), 0xff);
    return t;
  });
  // 00817910 CUP_STAGE vf (stream): a flag byte (local at E-5): set, a new
  // round holder at +0x1c (00817520) reads itself (vf +0x28; false ends
  // false). A u16 count at +0x24 of 8-byte records at +0x20 (new array):
  // a reference (0073bf10) and three u8 at +4..+6, each record stopping at
  // its first failed read. A second flag byte: set, for each round of the
  // holder (i8 +0x14; the round by its list +0xc, vf +0x24 with the index
  // dword at E-4) an array of i16 round +0x28 tie records (0x46 bytes each,
  // 0080f670) goes to +0x28's slot and each tie reads itself (008123a0).
  // Then u8 +0x2c and the stage's own part (007f13f0). True.
  def(0x00817910, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, S = u32(E - 0x10), S2 = u32(E - 0x18);
    t = u32(t); s = u32(s);
    at(R, u32(S - 8), RD_U8, s, u32(E - 5));
    if (m.u8(u32(E - 5))) {
      const o = u32(at(R, u32(S - 8), 0x009740c0, null, 0x48));
      const h = o ? u32(at(R, u32(S - 4), 0x00817520, o)) : 0;
      m.w32(u32(t + 0x1c), h);
      const r = vat(R, u32(S - 8), h, 0x28, s);
      if ((r & 0xff) === 0) return r;
    }
    at(R, u32(S2 - 8), RD_U16, s, u32(t + 0x24));
    const n = m.u16(u32(t + 0x24));
    if (n) {
      const p = u32(at(R, u32(S2 - 8), 0x009740c0, null, u32(i16(n) * 8)));
      m.w32(u32(t + 0x20), p);
      for (let b = 0; i16(b) < i16(m.u16(u32(t + 0x24))); b = (b + 1) & 0xffff) {
        const rec = u32(m.u32(u32(t + 0x20)) + i16(b) * 8);
        if (!(at(R, u32(S2 - 0xc), 0x0073bf10, DB, rec, s) & 0xff)) continue;
        if (!(at(R, u32(S2 - 8), RD_U8, s, u32(rec + 4)) & 0xff)) continue;
        if (!(at(R, u32(S2 - 8), RD_U8, s, u32(rec + 5)) & 0xff)) continue;
        at(R, u32(S2 - 8), RD_U8, s, u32(rec + 6));
      }
    }
    at(R, u32(S2 - 8), RD_U8, s, u32(E - 5));
    if (m.u8(u32(E - 5))) {
      let h = m.u32(u32(t + 0x1c));
      const arr = u32(at(R, u32(S2 - 8), 0x009740c0, null, u32(i8(m.u8(u32(h + 0x14))) * 4)));
      m.w32(u32(t + 0x28), arr);
      m.w8(u32(E - 4), 0);
      while (i8(m.u8(u32(E - 4))) < i8(m.u8(u32(m.u32(u32(t + 0x1c)) + 0x14)))) {
        h = m.u32(u32(t + 0x1c));
        const rd = u32(vat(R, u32(S2 - 8), u32(h + 0xc), 0x24, m.u32(u32(E - 4))));
        const cnt = i16(m.u16(u32(rd + 0x28)));
        let ties = u32(at(R, u32(S2 - 8), 0x009740c0, null, u32(Math.imul(cnt, 0x46))));
        if (ties) {
          for (let k = 0, c = ties; k < cnt; k++, c = u32(c + 0x46)) at(R, u32(S2 - 4), 0x0080f670, c);
        }
        const slot = i8(m.u8(u32(E - 4))) * 4;
        m.w32(u32(m.u32(u32(t + 0x28)) + slot), ties);
        for (let d = 0; i16(d) < i16(m.u16(u32(rd + 0x28))); d = (d + 1) & 0xffff) {
          at(R, u32(S2 - 8), 0x008123a0, u32(m.u32(u32(m.u32(u32(t + 0x28)) + slot)) + i16(d) * 0x46), s);
        }
        m.w8(u32(E - 4), (m.u8(u32(E - 4)) + 1) & 0xff);
      }
    }
    at(R, u32(S2 - 8), RD_U8, s, u32(t + 0x2c));
    at(R, u32(S2 - 8), 0x007f13f0, t, s);
    return 1;
  });
  // 007f12b0 (stream): u8 +0, u8 +1, u16 +2; eax 1, or 0 at the first
  // failed read.
  def(0x007f12b0, 1, 'u32', (R, t, s) => {
    const S = u32(R.sp - 8);
    t = u32(t);
    if (!(at(R, u32(S - 8), RD_U8, s, t) & 0xff)) return 0;
    if (!(at(R, u32(S - 8), RD_U8, s, u32(t + 1)) & 0xff)) return 0;
    if (!(at(R, u32(S - 8), RD_U16, s, u32(t + 2)) & 0xff)) return 0;
    return 1;
  });
  // 007f1300 (source): copies a word from the source. Returns this.
  def(0x007f1300, 1, 'u32', (R, t, p) => { R.m.w32(u32(t), R.m.u32(u32(p))); return u32(t); });
  // 008163c0 cup round reader (0x74 bytes; stream): u8 +0, the dates at +4
  // and +0x10 (vf +0x10), a reference (00468500 with 00d54f28) at +0x1c, a
  // u16 at +0x20 (before version 3 a byte, sign-extended), then a run of
  // fields to +0x65; a count byte read into the stream argument's own slot
  // of 4-byte records (007f12b0 into the local at E-0x18, appended to the
  // list +0x58 by value; a failed read ends false); last the array reader
  // on the stack (vftable 00c28a4c over +0x68, at E-0x14) reads (vf +8; its
  // result not looked at). True.
  def(0x008163c0, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, S = u32(E - 0x2c);
    t = u32(t); s = u32(s);
    const RDR = u32(E - 0x14);
    m.w32(RDR, 0x00c28a4c); m.w32(u32(E - 0x10), u32(t + 0x68));
    const rd = (f, o) => at(R, u32(S - 8), f, s, u32(t + o));
    rd(RD_U8, 0);
    vat(R, u32(S - 8), u32(t + 4), 0x10, s);
    vat(R, u32(S - 8), u32(t + 0x10), 0x10, s);
    at(R, u32(S - 0x10), 0x00468500, DB, u32(t + 0x1c), s, m.u32(0x00d54f28));
    if (i8(m.u8(0x00d247f4)) >= 3) rd(RD_U16, 0x20);
    else {
      at(R, u32(S - 8), RD_U8, s, u32(E - 0x19));
      m.w16(u32(t + 0x20), i8(m.u8(u32(E - 0x19))) & 0xffff);
    }
    rd(RD_U16B, 0x22); rd(RD_U8, 0x24); rd(RD_U8, 0x25);
    for (const o of [0x26, 0x28, 0x2a, 0x2c]) rd(RD_U16, o);
    rd(RD_U16B, 0x2e); rd(RD_U16B, 0x30);
    rd(RD_U8, 0x32); rd(RD_U8, 0x33); rd(RD_U8, 0x34);
    rd(RD_U16, 0x36); rd(RD_U16, 0x38); rd(RD_U8, 0x3a); rd(RD_U16, 0x3c); rd(RD_U8, 0x3e);
    rd(RD_U32, 0x40); rd(RD_U32, 0x44); rd(RD_U32, 0x48); rd(RD_U8, 0x4c);
    for (let k = 0; k < 2; k++) for (const o of [0x4d, 0x4f, 0x51, 0x53]) rd(RD_U8, o + k);
    rd(RD_U8, 0x64); rd(RD_U8, 0x65);
    at(R, u32(S - 8), RD_U8, s, u32(E + 4));
    for (let b = 0; i8(b) < i8(m.u8(u32(E + 4))); b = (b + 1) & 0xff) {
      if (!(at(R, u32(S - 8), 0x007f12b0, u32(E - 0x18), s) & 0xff)) return 0;
      vat(R, u32(S - 8), u32(t + 0x58), 4, m.u32(u32(E - 0x18)));
    }
    vat(R, u32(S - 8), RDR, 8, s);
    return 1;
  });
  // 00817840 T_STREAM_DEL_ARRAY<CUP_ROUND> vf2 (this {+4 the array};
  // stream): a count byte (E-5); that many new 0x74-byte rounds (two empty
  // dates, lists at +0x58 / +0x68) read themselves (008163c0) and are
  // appended (vf +4). A null new or a failed read: false.
  def(0x00817840, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, S = u32(E - 0x18);
    m.w32(u32(E - 4), t);
    const r = at(R, u32(E - 0x10), RD_U8, s, u32(E - 5));
    if ((r & 0xff) === 0) return r;
    m.w8(u32(E - 6), 0);
    while (i8(m.u8(u32(E - 6))) < i8(m.u8(u32(E - 5)))) {
      const o = u32(at(R, u32(S - 8), 0x009740c0, null, 0x74));
      if (!o) return 0;
      m.w16(u32(o + 0xa), 0x76c); m.w16(u32(o + 8), 0); m.w32(u32(o + 4), 0x00add61c); m.w8(u32(o + 0xc), 0);
      m.w16(u32(o + 0x16), 0x76c); m.w16(u32(o + 0x14), 0); m.w32(u32(o + 0x10), 0x00add61c); m.w8(u32(o + 0x18), 0);
      m.w32(u32(o + 0x58), 0x00c28584); m.w32(u32(o + 0x5c), 0); m.w8(u32(o + 0x60), 0);
      m.w32(u32(o + 0x6c), 0); m.w8(u32(o + 0x70), 0); m.w32(u32(o + 0x68), 0x00c2878c);
      if (!(at(R, u32(S - 8), 0x008163c0, o, u32(s)) & 0xff)) return 0;
      vat(R, u32(S - 8), m.u32(u32(m.u32(u32(E - 4)) + 4)), 4, o);
      m.w8(u32(E - 6), (m.u8(u32(E - 6)) + 1) & 0xff);
    }
    return 1;
  });
  // 0080fd10 / 0080fdd0 T_STREAM_ARRAY vf2 of 16- / 12-byte records (this
  // {+4 the array}; stream): a u16 count into the stream argument's slot;
  // each record read into a local (its vf +8; false ends false) and
  // appended by value (vf +4 of the array; the pushed copy's unwritten
  // bytes are what the stack held).
  def(0x0080fd10, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, S = u32(E - 0x2c), L = u32(E - 0x1c);
    m.w32(L, 0x00c28994);
    at(R, u32(S - 8), RD_U16, s, u32(E + 4));
    for (let k = 0; i16(k) < i16(m.u16(u32(E + 4))); k = (k + 1) & 0xffff) {
      // esi = the counter, edi = this, ebx = stream at the read (W1-Z1)
      if (!(withRegs(R, { esi: k, edi: u32(t), ebx: u32(s) }, () => vat(R, u32(S - 8), L, 8, s)) & 0xff)) return 0;
      const w1 = u32((m.u32(u32(S - 0xc)) & 0xffff0000) | m.u16(u32(E - 0x18)));
      const w3 = u32((m.u32(u32(S - 4)) & ~0xff) | m.u8(u32(E - 0x10)));
      vat(R, u32(S - 0x14), m.u32(u32(t + 4)), 4, 0x00c28994, w1, m.u32(u32(E - 0x14)), w3);
    }
    return 1;
  });
  def(0x0080fdd0, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, S = u32(E - 0x28), L = u32(E - 0x18);
    m.w32(L, 0x00c289a4);
    at(R, u32(S - 8), RD_U16, s, u32(E + 4));
    for (let k = 0; i16(k) < i16(m.u16(u32(E + 4))); k = (k + 1) & 0xffff) {
      if (!(vat(R, u32(S - 8), L, 8, s) & 0xff)) return 0;
      const w1 = u32(m.u8(u32(E - 0x14)) | (m.u8(u32(S - 7)) << 8) | (m.u16(u32(E - 0x12)) << 16));
      vat(R, u32(S - 0x10), m.u32(u32(t + 4)), 4, 0x00c289a4, w1, m.u32(u32(E - 0x10)));
    }
    return 1;
  });
  // 0080ff10 / 0080ff90 T_STREAM_DEL_ARRAY vf2 (this {+4 the array};
  // stream): a count byte read into the stream argument's slot; that many
  // new records (5 bytes: 0080ecc0; 8 bytes: 0080ea80) read and appended.
  const delArray = (size, reader) => (R, t, s) => {
    const m = R.m, E = R.sp, S = u32(E - 0x10);
    s = u32(s);
    const r = at(R, u32(E - 0x10), RD_U8, s, u32(E + 4));
    if ((r & 0xff) === 0) return r;
    for (let b = 0; i8(b) < i8(m.u8(u32(E + 4))); b = (b + 1) & 0xff) {
      const o = u32(at(R, u32(S - 8), 0x009740c0, null, size));
      if (!o) return 0;
      if (!(at(R, u32(S - 8), reader, o, s) & 0xff)) return 0;
      vat(R, u32(S - 8), m.u32(u32(t + 4)), 4, o);
    }
    return 1;
  };
  def(0x0080ff10, 1, 'u8', delArray(5, 0x0080ecc0));
  def(0x0080ff90, 1, 'u8', delArray(8, 0x0080ea80));
  // 00800d40 T_ARRAY<OFFSET_DATE> vf1 (one word by value): room for count +
  // 1 (007e5dc0 with 0), the word copied into the next slot (007f1300).
  // Returns the old count (from the count byte, zero-extended).
  def(0x00800d40, 1, 'u32', (R, t, v) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    at(R, u32(E - 0x10), 0x007e5dc0, t, (m.u8(u32(t + 8)) + 1) & 0xff, 0);
    at(R, u32(E - 0xc), 0x007f1300, u32(m.u32(u32(t + 4)) + i8(m.u8(u32(t + 8))) * 4), u32(E + 4));
    const n = (m.u8(u32(t + 8)) + 1) & 0xff;
    m.w8(u32(t + 8), n);
    return u32(n - 1);
  });
  // the settings records made by type (008b5f40): plain constructors
  const ctor = (base, vt) => (R, t) => { if (base) at(R, u32(R.sp - 8), base, t); R.m.w32(u32(t), vt); return u32(t); };
  def(0x007e1440, 0, 'u32', (R, t) => { R.m.w32(u32(t), 0x00c2692c); return u32(t); });
  def(0x007e3de0, 0, 'u32', ctor(0x007e1440, 0x00c26ad8));
  def(0x007e4a30, 0, 'u32', ctor(0x007e3de0, 0x00c26b08));
  def(0x007e4b80, 0, 'u32', ctor(0x007e3de0, 0x00c26bcc));
  // W1-Z1: types 1, 6 to 10, 12, 13, 52 and 55 (reached on other saves only)
  def(0x007e4af0, 0, 'u32', ctor(0x007e3de0, 0x00c26b84));
  def(0x007e4b20, 0, 'u32', ctor(0x007e3de0, 0x00c26b9c));
  def(0x007e4b50, 0, 'u32', ctor(0x007e3de0, 0x00c26bb4));
  def(0x007e4a10, 0, 'u32', ctor(0x007e3de0, 0x00c26af0));
  def(0x007e4a90, 0, 'u32', ctor(0x007e3de0, 0x00c26b54));
  def(0x007e4ac0, 0, 'u32', ctor(0x007e3de0, 0x00c26b6c));
  def(0x007e7d30, 0, 'u32', ctor(0x007e3de0, 0x00c26bec));
  def(0x007f0cb0, 0, 'u32', ctor(0x007e3de0, 0x00c2713c));
  def(0x008152a0, 0, 'u32', ctor(0x008115b0, 0x00c28bb8));
  def(0x00811640, 0, 'u32', ctor(0x008115b0, 0x00c28b5c));
  def(0x008115b0, 0, 'u32', ctor(0x007e1440, 0x00c28b0c));
  def(0x008115e0, 0, 'u32', ctor(0x008115b0, 0x00c28b34));
  def(0x00811610, 0, 'u32', ctor(0x008115b0, 0x00c28b48));
  // 008b5f40 (cdecl: type byte): a new settings record of that type (the
  // switch of the original, case -> size and constructor, the constructor
  // entered by a tail jump at the caller's esp), or 0 for types not listed
  // or a null new.
  const SETTING_TYPES = {
    1: [0xc, 0x007e4a10], 2: [0xc, 0x007e4a30], 3: [0x14, 0x00c26b20], 4: [0x18, 0x00c26c04], 5: [0x14, 0x00c26b3c],
    6: [0x10, 0x007e4a90], 7: [0x10, 0x007e4ac0], 8: [0xc, 0x007e4af0], 9: [0x10, 0x007e4b20], 10: [0x10, 0x007e4b50],
    11: [0xc, 0x007e4b80], 12: [0xc, 0x007e7d30], 13: [0x14, 0x007f0cb0], 51: [0x18, 0x00c28b20], 52: [0x14, 0x008152a0],
    53: [0x14, 0x008115e0], 54: [0x10, 0x00811610], 55: [0x14, 0x00811640],
  };
  def(0x008b5f40, 1, 'u32', (R, ecx, type) => {
    const m = R.m, E = R.sp;
    const c = SETTING_TYPES[i8(type)];
    if (!c) return 0;
    const o = u32(at(R, u32(E - 8), 0x009740c0, null, c[0]));
    if (!o) return 0;
    const k = i8(type);
    if (k === 3 || k === 4 || k === 5 || k === 51) {
      // inline: vftable, a date-like record (00c267d8) and two -1 words
      const d = k === 51 ? 0xc : 8;
      m.w32(o, c[1]);
      m.w32(u32(o + d), 0x00c267d8);
      m.w32(u32(o + d + 4), 0xffffffff);
      m.w32(u32(o + d + 8), 0xffffffff);
      return o;
    }
    return R.call(c[1], o);
  });

  // 00811800 CUP_SETTINGS vf (stream): four array readers on the stack
  // (E-0x2c .. E-0x14, vftables 00c28a0c / 1c / 2c / 3c over +0xc, +0x24,
  // +0x30, +0x3c); u16 +8, the four readers (vf +8, results not looked
  // at), from version 9 (i8 at 00d247f4) u8 +0xa; a count byte into the
  // stream argument's slot of settings records: a type byte into the dword
  // at E-0x30 (passed whole) makes one (008b5f40; none ends false), which
  // reads itself (vf +8) and is appended to +0x18 (vf +4). Then the stage
  // settings part (007f1690). True.
  def(0x00811800, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, S = u32(E - 0x40);
    t = u32(t); s = u32(s);
    const rdr = [[0x2c, 0x00c28a0c, 0xc], [0x24, 0x00c28a1c, 0x24], [0x1c, 0x00c28a2c, 0x30], [0x14, 0x00c28a3c, 0x3c]];
    for (const [o, vt, f] of rdr) { m.w32(u32(E - o), vt); m.w32(u32(E - o + 4), u32(t + f)); }
    at(R, u32(S - 8), RD_U16, s, u32(t + 8));
    for (const [o] of rdr) vat(R, u32(S - 8), u32(E - o), 8, s);
    if (i8(m.u8(0x00d247f4)) >= 9) at(R, u32(S - 8), RD_U8, s, u32(t + 0xa));
    at(R, u32(S - 8), RD_U8, s, u32(E + 4));
    for (let b = 0; i8(b) < i8(m.u8(u32(E + 4))); b = (b + 1) & 0xff) {
      at(R, u32(S - 8), RD_U8, s, u32(E - 0x30));
      const o = u32(at(R, u32(S - 8), 0x008b5f40, null, m.u32(u32(E - 0x30))));
      if (!o) return 0;
      vat(R, u32(S - 8), o, 8, s);
      vat(R, u32(S - 8), u32(t + 0x18), 4, o);
    }
    at(R, u32(S - 8), 0x007f1690, t, s);
    return 1;
  });

  // -- group stages --------------------------------------------------------------------
  // 0081b100 GROUP_SETTINGS vf (stream): an array reader on the stack
  // (E-0x14, vftable 00c28e18 over +0xc); u8 +8, +9, +0xa, +0x18; the
  // reader (vf +8); two flag bytes read into the stream argument's slot,
  // each set one making a small record (8 bytes, 00c28df8, at +0x1c; 0xc
  // bytes, 00c28e08, at +0x20) that reads itself (vf +8); then the stage
  // settings part (007f1690). True.
  def(0x0081b100, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, S = u32(E - 0x1c);
    t = u32(t); s = u32(s);
    m.w32(u32(E - 0x14), 0x00c28e18); m.w32(u32(E - 0x10), u32(t + 0xc));
    for (const o of [8, 9, 0xa, 0x18]) at(R, u32(S - 8), RD_U8, s, u32(t + o));
    vat(R, u32(S - 8), u32(E - 0x14), 8, s);
    for (const [size, vt, f] of [[8, 0x00c28df8, 0x1c], [0xc, 0x00c28e08, 0x20]]) {
      at(R, u32(S - 8), RD_U8, s, u32(E + 4));
      if (!m.u8(u32(E + 4))) continue;
      const o = u32(at(R, u32(S - 8), 0x009740c0, null, size));
      if (o) m.w32(o, vt);
      m.w32(u32(t + f), o);
      vat(R, u32(S - 8), o, 8, s);
    }
    at(R, u32(S - 8), 0x007f1690, t, s);
    return 1;
  });
  // 00818ad0 GROUP_TEAM vf2 (stream): a reference (0073bf10) at +4, u8 +8,
  // u8 +9; eax 1, or 0 at the first that fails.
  def(0x00818ad0, 1, 'u32', (R, t, s) => {
    const S = u32(R.sp - 8);
    t = u32(t);
    if (!(at(R, u32(S - 0xc), 0x0073bf10, DB, u32(t + 4), s) & 0xff)) return 0;
    if (!(at(R, u32(S - 8), RD_U8, s, u32(t + 8)) & 0xff)) return 0;
    if (!(at(R, u32(S - 8), RD_U8, s, u32(t + 9)) & 0xff)) return 0;
    return 1;
  });
  // 00818ca0 GROUP_TEAM constructor (only run through 00a400ac): vftable.
  def(0x00818ca0, 0, 'u32', (R, t) => { R.m.w32(u32(t), 0x00c28de8); return u32(t); });
  // 0081dd20 constructor: the stage base (007f16b0 with 0, 0), vftable
  // 00c2907c, an array at +0x28 (00c28fec), +0x1c, +0x20, +0x24 cleared.
  def(0x0081dd20, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    at(R, u32(E - 0x14), 0x007f16b0, t, 0, 0);
    m.w32(t, 0x00c2907c);
    m.w32(u32(t + 0x2c), 0); m.w8(u32(t + 0x30), 0);
    m.w32(u32(t + 0x28), 0x00c28fec);
    m.w32(u32(t + 0x20), 0); m.w16(u32(t + 0x24), 0); m.w32(u32(t + 0x1c), 0);
    return t;
  });
  // 008193c0 T_STREAM_DEL_ARRAY<LEAGUE_SETTINGS> vf2 (this {+4 the array};
  // stream): a count byte into the stream argument's slot; that many new
  // 0x84-byte settings (007ed870) read themselves (vf +0x28) and are
  // appended (vf +4). A null new or a failed read: false.
  def(0x008193c0, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, S = u32(E - 0x20);
    s = u32(s);
    const r = at(R, u32(E - 0x20), RD_U8, s, u32(E + 4));
    if ((r & 0xff) === 0) return r;
    for (let b = 0; i8(b) < i8(m.u8(u32(E + 4))); b = (b + 1) & 0xff) {
      const o = u32(at(R, u32(S - 8), 0x009740c0, null, 0x84));
      m.w32(u32(E - 0x10), o);
      const x = o ? u32(at(R, u32(S - 4), 0x007ed870, o)) : 0;
      if (!x) return 0;
      if (!(vat(R, u32(S - 8), x, 0x28, s) & 0xff)) return 0;
      vat(R, u32(S - 8), m.u32(u32(t + 4)), 4, x);
    }
    return 1;
  });
  // 0081eef0 GROUP_STAGE vf (stream): a flag byte (E-0x11): set, a new
  // 0x24-byte group holder at +0x1c reads itself (vf +0x28; false ends
  // false). A u16 count at +0x24 of 0xc-byte GROUP_TEAM records at +0x20
  // (a counted array: the count word, then the records built by 00a400ac
  // with 00818ca0 / 0081afc0), each read (vf +8). For each group of the
  // holder (i8 +8) a new 0x54-byte league stage (007f16b0 base, its
  // fields) with +4 = this reads itself (vf +0x58; false ends false) and
  // is appended to +0x28 (vf +4). Then the stage's own part (007f13f0).
  def(0x0081eef0, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, S = u32(E - 0x20), S2 = u32(E - 0x24);
    t = u32(t); s = u32(s);
    at(R, u32(S - 8), RD_U8, s, u32(E - 0x11));
    if (m.u8(u32(E - 0x11))) {
      const o = u32(at(R, u32(S - 8), 0x009740c0, null, 0x24));
      if (o) {
        m.w32(u32(o + 4), 0); m.w32(o, 0x00c2911c); m.w32(u32(o + 0x10), 0); m.w8(u32(o + 0x14), 0);
        m.w32(u32(o + 0xc), 0x00c2904c); m.w8(u32(o + 9), 0); m.w8(u32(o + 0x18), 0);
        m.w32(u32(o + 0x1c), 0); m.w32(u32(o + 0x20), 0);
      }
      m.w32(u32(t + 0x1c), o);
      const r = vat(R, u32(S - 8), o, 0x28, s);
      if ((r & 0xff) === 0) return r;
    }
    at(R, u32(S2 - 8), RD_U16, s, u32(t + 0x24));
    const n = m.u16(u32(t + 0x24));
    if (n) {
      const c = i16(n);
      let p = u32(at(R, u32(S2 - 8), 0x009740c0, null, u32(c * 12 + 4)));
      if (p) {
        m.w32(p, c);
        p = u32(p + 4);
        m.w32(u32(E - 0x10), p);
        at(R, u32(S2 - 0x18), 0x00a400ac, 0, p, 0xc, c, 0x00818ca0, 0x0081afc0);
        p = m.u32(u32(E - 0x10));
      }
      m.w32(u32(t + 0x20), p);
      for (let k = 0; i16(k) < i16(m.u16(u32(t + 0x24))); k = (k + 1) & 0xffff) {
        vat(R, u32(S2 - 8), u32(m.u32(u32(t + 0x20)) + i16(k) * 12), 8, s);
      }
    }
    if (i8(m.u8(u32(m.u32(u32(t + 0x1c)) + 8))) > 0) {
      let k = 0;
      do {
        let o = u32(at(R, u32(S2 - 8), 0x009740c0, null, 0x54));
        m.w32(u32(E - 0x10), o);
        if (o) {
          at(R, u32(S2 - 0xc), 0x007f16b0, o, 0, 0);
          m.w32(o, 0x00ae5e6c);
          m.w32(u32(o + 0x34), 0); m.w16(u32(o + 0x38), 0); m.w16(u32(o + 0x3c), 0);
          m.w32(u32(o + 0x30), 0x00ae5c8c);
          m.w32(u32(o + 0x40), 0x00ab53bc); m.w16(u32(o + 0x46), 0x76c); m.w16(u32(o + 0x44), 0);
          m.w32(u32(o + 0x48), 0x00ae4f44); m.w32(u32(o + 0x4c), 0); m.w8(u32(o + 0x50), 0);
          m.w32(u32(o + 0x24), 0); m.w32(u32(o + 0x1c), 0); m.w8(u32(o + 0x20), 0);
        }
        m.w32(u32(o + 4), t);
        if (!(vat(R, u32(S2 - 8), o, 0x58, s) & 0xff)) return 0;
        vat(R, u32(S2 - 8), u32(t + 0x28), 4, o);
        k = (k + 1) | 0;
      } while (i16(k) < i8(m.u8(u32(m.u32(u32(t + 0x1c)) + 8))));
    }
    at(R, u32(S2 - 8), 0x007f13f0, t, s);
    return 1;
  });

  // -- seedings ------------------------------------------------------------------------
  // 008b7a90 CONTINENTAL_CUP_SEEDING vf8 (stream): an array reader on the
  // stack (E-0x14: vftable 00c4121c over +4) reads (its vf +8, called
  // through 00c41224). al: whether it read.
  def(0x008b7a90, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, S = u32(E - 0x14);
    m.w32(S, 0x00c4121c); m.w32(u32(E - 0x10), u32(t + 4));
    const r = at(R, u32(S - 8), m.u32(0x00c41224), S, s);
    return lowByte(r, (r & 0xff) ? 1 : 0);
  });
  // 00899970 AFR_SEEDING vf8 (stream): the date at +0x18 (vf +0x10), three
  // references (0073bbe0) at +0x24, +0x28, +0x2c, then the base part
  // (008b7a90); false at the first that fails.
  def(0x00899970, 1, 'u8', (R, t, s) => {
    const S = u32(R.sp - 8);
    t = u32(t);
    let r = vat(R, u32(S - 8), u32(t + 0x18), 0x10, s);
    if ((r & 0xff) === 0) return lowByte(r, 0);
    for (const o of [0x24, 0x28, 0x2c]) {
      r = at(R, u32(S - 0xc), 0x0073bbe0, DB, u32(t + o), s);
      if ((r & 0xff) === 0) return lowByte(r, 0);
    }
    return at(R, u32(S - 8), 0x008b7a90, t, s);
  });
  // 008b7e30 T_STREAM_DEL_ARRAY<TEAM_LAST_POSITION> vf2 (this {+4 the
  // array}; stream): a u16 count into the stream argument's slot; that many
  // new 0x10-byte records read (008b7dc0) and appended. A null new or a
  // failed read: false.
  def(0x008b7e30, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, S = u32(E - 0x10);
    s = u32(s);
    const r = at(R, u32(E - 0x10), RD_U16, s, u32(E + 4));
    if ((r & 0xff) === 0) return r;
    for (let k = 0; i16(k) < i16(m.u16(u32(E + 4))); k = (k + 1) & 0xffff) {
      const o = u32(at(R, u32(S - 8), 0x009740c0, null, 0x10));
      if (!o) return 0;
      if (!(at(R, u32(S - 8), 0x008b7dc0, o, s) & 0xff)) return 0;
      vat(R, u32(S - 8), m.u32(u32(t + 4)), 4, o);
    }
    return 1;
  });

  // -- competition history --------------------------------------------------------------
  // 0072cc70 COMP_HISTORY destructor: the vftables at +0xc and +0 reset (a
  // null this writes at 0: the original faults).
  def(0x0072cc70, 0, null, (R, t) => {
    t = u32(t);
    if (!t) throw new Error('0072cc70 on null: the original faults');
    R.m.w32(u32(t + 0xc), 0x00ab534c);
    R.m.w32(t, 0x00ab53dc);
    return 0;
  });
  // 0072cc30 COMP_HISTORY vf0 (flags): destroyed (0072cc70); bit 0 gives
  // the 0x28-byte block back to its pool (0071d2d0). Returns this.
  def(0x0072cc30, 1, 'u32', (R, t, flags) => {
    const E = R.sp;
    t = u32(t);
    at(R, u32(E - 8), 0x0072cc70, t);
    if (flags & 1) at(R, u32(E - 0x10), 0x0071d2d0, null, t, 0x28);
    return t;
  });
  // 0079d0d0 COMP_HISTORY vf2 (on the part at +0xc; stream): u32 +4, u16
  // +8, u32 +0xc, +0x10, +0x14, +0x18 (the stream argument's slot and the
  // one below the return address are reused for two field addresses); then
  // the ids become pointers: +4 a club (container at 00d54ee0: its local
  // part below +0x14, else the database part below its count, else none),
  // the others people (00732240 on the database); -1 is none. al 1.
  def(0x0079d0d0, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, S = u32(E - 0x14);
    t = u32(t); s = u32(s);
    at(R, u32(S - 8), RD_U32, s, u32(t + 4));
    at(R, u32(S - 8), RD_U16, s, u32(t + 8));
    at(R, u32(S - 8), RD_U32, s, u32(t + 0xc));
    m.w32(u32(E + 4), u32(t + 0x10));
    at(R, u32(S - 8), RD_U32, s, u32(t + 0x10));
    m.w32(u32(E - 4), u32(t + 0x14));
    at(R, u32(S - 8), RD_U32, s, u32(t + 0x14));
    at(R, u32(S - 8), RD_U32, s, u32(t + 0x18));
    let id = m.u32(u32(t + 4)) | 0, club = 0;
    if (id !== -1) {
      const c = m.u32(0x00d54ee0);
      if (id < (m.u32(u32(c + 0x14)) | 0)) club = vat(R, u32(S - 8), u32(c + 0xc), 0x24, u32(id));
      else {
        const c2 = m.u32(c);
        if (id < (m.u32(u32(c2 + 8)) | 0)) club = vat(R, u32(S - 8), c2, 0x24, u32(id));
      }
    }
    m.w32(u32(t + 4), club);
    let r = 0;
    for (const f of [u32(t + 0xc), m.u32(u32(E + 4)), m.u32(u32(E - 4)), u32(t + 0x18)]) {
      const v = m.u32(f);
      r = v === 0xffffffff ? 0 : u32(at(R, u32(S - 8), 0x00732240, DB, v));
      m.w32(f, r);
    }
    return lowByte(r, 1);
  });
  // 007d0af0 (list node constructor: source, flag): links +4, +8 cleared;
  // flag set: a new 0x28-byte COMP_HISTORY from its pool (0071d440) gets
  // the source's fields +4 .. +0x24 and goes to +0; else +0 = the source.
  // Returns this.
  def(0x007d0af0, 2, 'u32', (R, t, src, flag) => {
    const m = R.m, E = R.sp;
    t = u32(t); src = u32(src);
    m.w32(u32(t + 8), 0); m.w32(u32(t + 4), 0);
    if (!(flag & 0xff)) { m.w32(t, src); return t; }
    const o = u32(at(R, u32(E - 0xc), 0x0071d440, null, 0x28));
    if (o) {
      m.w32(u32(o + 0xc), 0x00ab534c);
      m.w32(o, 0x00c0c588);
      m.w32(u32(o + 0xc), 0x00c0c578);
    }
    m.w32(t, o);
    if (!o) return t;
    for (const f of [4, 8, 0x10]) m.w32(u32(o + f), m.u32(u32(src + f)));
    m.w16(u32(o + 0x14), m.u16(u32(src + 0x14)));
    for (const f of [0x18, 0x1c, 0x20, 0x24]) m.w32(u32(o + f), m.u32(u32(src + f)));
    return t;
  });
  // 007d1ca0 (linked list {u16 count, +4 head, +8 tail}; source, flag): a
  // new 0xc-byte node (007d0af0) as the head of an empty list or after the
  // tail (back link at +8); the count grows and the tail moves to it.
  // Returns the node's first word, or 0 when the node is missing.
  def(0x007d1ca0, 2, 'u32', (R, t, src, flag) => {
    const m = R.m, E = R.sp, S = u32(E - 0x14);
    t = u32(t);
    const o = u32(at(R, u32(S - 8), 0x009740c0, null, 0xc));
    m.w32(u32(E - 0x10), o);
    const nd = o ? u32(at(R, u32(S - 0xc), 0x007d0af0, o, u32(src), u32(flag))) : 0;
    if (m.u16(t) === 0) {
      m.w32(u32(t + 4), nd);
      if (!nd) return 0;
    } else {
      const tail = m.u32(u32(t + 8));
      m.w32(u32(tail + 4), nd);
      if (!nd) return 0;
      m.w32(u32(nd + 8), tail);
    }
    m.w16(t, (m.u16(t) + 1) & 0xffff);
    m.w32(u32(t + 8), nd);
    return m.u32(nd);
  });
  // 0066b810 (pointer array {+4 data, +8 u16 count, +0xc u16 capacity};
  // value, index): a full array grows by 50 (00401050); the slots from the
  // index up move one place; the value goes in at the index and the count
  // grows. Returns the index argument.
  def(0x0066b810, 2, 'u32', (R, t, v, idx) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    let cap = m.u16(u32(t + 0xc));
    if (m.u16(u32(t + 8)) === cap) {
      cap = (cap + 0x32) & 0xffff;
      m.w16(u32(t + 0xc), cap);
      m.w32(u32(t + 4), at(R, u32(E - 0x10), REALLOC, HEAP, m.u32(u32(t + 4)), u32(i16(cap) * 4)));
    }
    const n = m.u16(u32(t + 8));
    if (i16(n) > i16(idx)) {
      let c = i16(n) * 4;
      for (let k = (n - idx) & 0xffff; k > 0; k--) {
        const d = m.u32(u32(t + 4));
        m.w32(u32(d + c), m.u32(u32(d + c - 4)));
        c -= 4;
      }
    }
    m.w16(u32(t + 8), (m.u16(u32(t + 8)) + 1) & 0xffff);
    m.w32(u32(m.u32(u32(t + 4)) + i16(idx) * 4), v);
    return u32(idx);
  });
  // 007db300 (sorted pointer array {+4 data, +8 i16 count}; key, compare
  // function): binary search, the function called (cdecl) with the slot's
  // address and the key argument's address; ax: the slot found, or where
  // the key would go. The key's slot (E + 4) is the caller's push: the
  // compare function reads the key there. A caller that did not push the
  // arguments (R.call) gets a frame of its own below the entry esp with
  // the arguments written there (keyFrame), so the caller's locals above
  // it are not written (docs/game-heap.md 40, 43).
  def(0x007db300, 2, 'u16', (R, t, key, fn) => {
    const m = R.m, E = keyFrame(R, R.sp, key, fn), S = u32(E - 0x10);
    t = u32(t);
    let di = i16((m.u16(u32(t + 8)) - 1) & 0xffff), bx = 0;
    if (di < 0) return bx;
    for (;;) {
      const sum = i16(bx) + i16(di);
      const mid = (sum - (sum >> 31)) >> 1;
      const r = at(R, u32(S - 0xc), u32(fn), null, u32(m.u32(u32(t + 4)) + i16(mid) * 4), u32(E + 4)) | 0;
      if (r === 0) return i16(bx) <= i16(di) ? (mid & 0xffff) : (bx & 0xffff);
      if (r < 0) bx = (mid + 1) & 0xffff;
      else di = (mid - 1) & 0xffff;
      if (!(i16(bx) <= i16(di))) return bx & 0xffff;
    }
  });

  // -- team statistics records ------------------------------------------------------------
  // a run of plain reads with S the esp after the prologue (calls at S-8):
  // [kind, offset] with kind b u8, w u16 (009741b0), d u32
  function reads(R, S, s, t, list) {
    let r = 0;
    for (const [k, o] of list) r = at(R, u32(S - 8), k === 'b' ? RD_U8 : k === 'w' ? RD_U16 : RD_U32, s, u32(t + o));
    return r;
  }
  // 007b48a0 (stream): a reference (0073bf10) at +0, u8 +4, u8 +5; false at
  // the first that fails.
  def(0x007b48a0, 1, 'u8', (R, t, s) => {
    const S = u32(R.sp - 8);
    t = u32(t);
    let r = at(R, u32(S - 0xc), 0x0073bf10, DB, t, s);
    if ((r & 0xff) === 0) return lowByte(r, 0);
    r = at(R, u32(S - 8), RD_U8, s, u32(t + 4));
    if ((r & 0xff) === 0) return lowByte(r, 0);
    r = at(R, u32(S - 8), RD_U8, s, u32(t + 5));
    return lowByte(r, (r & 0xff) ? 1 : 0);
  });
  // 006248e0 (array of 8-byte slots {+4 data, i8 +8 count}; new count byte,
  // zero flag): the data reallocated to the new count; with the flag the
  // slots past the old count are zeroed (2 words each).
  def(0x006248e0, 2, null, (R, t, n, z) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const c = i8(n);
    // ebx, esi, edi saved here and by the callee: a later frame's record
    // (008afe70's) keeps bytes of them
    const old3 = R.regs || {};
    [['ebx', 4], ['esi', 8], ['edi', 0xc]].forEach(([g, o]) => { if (old3[g] !== undefined && old3[g] !== null) m.w32(u32(E - o), old3[g]); });
    m.w32(u32(E - 0x18), 0x00624900);
    const p = u32(withRegs(R, { esi: u32(c), edi: t }, () => at(R, u32(E - 0x18), REALLOC, HEAP, m.u32(u32(t + 4)), u32(c * 8))));
    m.w32(u32(t + 4), p);
    if (z & 0xff) {
      const old = i8(m.u8(u32(t + 8)));
      if (c - old) m.fill(u32(p + old * 8), u32((c - old) * 8), 0);
    }
    return 0;
  });
  // 007757f0 (stream): a reference (0073bbe0) into the stream argument's
  // slot, three references (00468500 with 00d54f28) at +0xc, +0x10, +0x14;
  // false at the first that fails; then +8 = the first's id (+8) or -1.
  def(0x007757f0, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, S = u32(E - 8);
    t = u32(t); s = u32(s);
    let r = at(R, u32(S - 0xc), 0x0073bbe0, DB, u32(E + 4), s);
    if ((r & 0xff) === 0) return lowByte(r, 0);
    for (const o of [0xc, 0x10, 0x14]) {
      r = at(R, u32(S - 0x10), 0x00468500, DB, u32(t + o), s, m.u32(0x00d54f28));
      if ((r & 0xff) === 0) return lowByte(r, 0);
    }
    const x = m.u32(u32(E + 4));
    const id = x ? m.u32(u32(x + 8)) : 0xffffffff;
    m.w32(u32(t + 8), id);
    return lowByte(id, 1);
  });
  // 007bca60 TEAM_COMP_STATS read (stream): a reference (0073bf10) at +0,
  // u16 +4, before version 2 a byte read into the stream argument's slot
  // and dropped, u8 +6..+9, u8 +0xa, +0xb, u32 +0xc, u8 triples (+0x10,
  // +0x15, +0x1a) .. (+0x14, +0x19, +0x1e), four dated records at +0x20,
  // +0x34, +0x48, +0x5c (u32, then the dates at +4 and +0xc: vf +0x10), u8
  // +0x70 .. +0x78. True.
  def(0x007bca60, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, S = u32(E - 0x10);
    t = u32(t); s = u32(s);
    at(R, u32(S - 0xc), 0x0073bf10, DB, t, s);
    at(R, u32(S - 8), RD_U16, s, u32(t + 4));
    if ((m.u32(0x00d24b30) | 0) < 2) at(R, u32(S - 8), RD_U8, s, u32(E + 4));
    for (let o = 6; o < 0xa; o++) at(R, u32(S - 8), RD_U8, s, u32(t + o));
    reads(R, S, s, t, [['b', 0xa], ['b', 0xb], ['d', 0xc]]);
    for (let k = 0; k < 5; k++) reads(R, S, s, t, [['b', 0x10 + k], ['b', 0x15 + k], ['b', 0x1a + k]]);
    for (const b of [0x20, 0x34, 0x48, 0x5c]) {
      at(R, u32(S - 8), RD_U32, s, u32(t + b));
      vat(R, u32(S - 8), u32(t + b + 4), 0x10, s);
      vat(R, u32(S - 8), u32(t + b + 0xc), 0x10, s);
    }
    let r = 0;
    for (let o = 0x70; o <= 0x78; o++) r = at(R, u32(S - 8), RD_U8, s, u32(t + o));
    return lowByte(r, 1);
  });
  // 007bcd40 (stream): u32 +0, +4, u8 +8 .. +0x15, u16 +0x16, u8 +0x18,
  // u16 +0x1a .. +0x24, u32 +0x28. True.
  def(0x007bcd40, 1, 'u8', (R, t, s) => {
    const S = u32(R.sp - 8);
    t = u32(t);
    const list = [['d', 0], ['d', 4]];
    for (let o = 8; o <= 0x15; o++) list.push(['b', o]);
    list.push(['w', 0x16], ['b', 0x18]);
    for (let o = 0x1a; o <= 0x24; o += 2) list.push(['w', o]);
    list.push(['d', 0x28]);
    return lowByte(reads(R, S, s, t, list), 1);
  });

  // 007c01a0 TEAM_COMP_STATS constructor: the reference +0x20, +0x34, +0x48,
  // +0x5c = -1, each followed by two empty dates (00ab53bc, day 0, year
  // 1900). Returns this.
  def(0x007c01a0, 0, 'u32', (R, t) => {
    const m = R.m;
    t = u32(t);
    for (const b of [0x20, 0x34, 0x48, 0x5c]) {
      m.w32(u32(t + b), 0xffffffff);
      for (const d of [4, 0xc]) { m.w32(u32(t + b + d), 0x00ab53bc); m.w16(u32(t + b + d + 6), 0x76c); m.w16(u32(t + b + d + 4), 0); }
    }
    return t;
  });
  // 007c00d0 T_STREAM_DEL_ARRAY<TEAM_COMP_STATS> vf2 (this {+4 the array};
  // stream): a u16 count (local at E-0x14); that many new 0x7c-byte
  // records (007c01a0) read (007bca60) and appended. A null new or a
  // failed read: false.
  def(0x007c00d0, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, S = u32(E - 0x20);
    s = u32(s);
    const r = at(R, u32(E - 0x20), RD_U16, s, u32(E - 0x14));
    if ((r & 0xff) === 0) return r;
    for (let k = 0; i16(k) < i16(m.u16(u32(E - 0x14))); k = (k + 1) & 0xffff) {
      const o = u32(at(R, u32(S - 8), 0x009740c0, null, 0x7c));
      m.w32(u32(E - 0x10), o);
      const x = o ? u32(at(R, u32(S - 4), 0x007c01a0, o)) : 0;
      if (!x) return 0;
      if (!(at(R, u32(S - 8), 0x007bca60, x, s) & 0xff)) return 0;
      vat(R, u32(S - 8), m.u32(u32(t + 4)), 4, x);
    }
    return 1;
  });
  // 007bf280 T_STREAM_DEL_ARRAY<PERSON_COMP_STATS> vf2 (this {+4 the
  // array}; stream): a u32 count into the stream argument's slot; that
  // many new 0x2c-byte records read (007bcd40) and appended. A null new or
  // a failed read: false.
  def(0x007bf280, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, S = u32(E - 0x10);
    s = u32(s);
    const r = at(R, u32(E - 0x10), RD_U32, s, u32(E + 4));
    if ((r & 0xff) === 0) return r;
    for (let k = 0; k < (m.u32(u32(E + 4)) | 0); k++) {
      const o = u32(at(R, u32(S - 8), 0x009740c0, null, 0x2c));
      if (!o) return 0;
      if (!(at(R, u32(S - 8), 0x007bcd40, o, s) & 0xff)) return 0;
      vat(R, u32(S - 8), m.u32(u32(t + 4)), 4, o);
    }
    return 1;
  });
  // 004350e0 FILE_TYPE copy constructor (source): vftable 00ab60ac, the
  // source's words +4, +8 and u16 +0xc. Returns this.
  def(0x004350e0, 1, 'u32', (R, t, src) => {
    const m = R.m;
    t = u32(t); src = u32(src);
    m.w32(t, 0x00ab60ac);
    m.w32(u32(t + 4), m.u32(u32(src + 4)));
    m.w32(u32(t + 8), m.u32(u32(src + 8)));
    m.w16(u32(t + 0xc), m.u16(u32(src + 0xc)));
    return t;
  });
  // 004ca380 (linked list {+4 head}): each node (0xc bytes: +0 object, +4
  // next) destroyed: the object by its vf +0 with 1, the node freed.
  def(0x004ca380, 0, null, (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0xc);
    t = u32(t);
    while (m.u32(u32(t + 4))) {
      const n = m.u32(u32(t + 4));
      const nx = m.u32(u32(n + 4));
      const o = m.u32(n);
      if (o) vat(R, u32(S - 8), o, 0, 1);
      at(R, u32(S - 8), 0x009740b0, null, n);
      m.w32(u32(t + 4), nx);
    }
    return 0;
  });
  // 007d3380 (the history file pair of the rule-group manager; index): two
  // file streams on the stack (E-0x448 index file, E-0x884 data file) and
  // an index record (E-0x898: vftable 00becc2c, +4 / +8 = -1). Index -1:
  // both closed, 0. Else the index file (folder this, name +0xc, the type
  // at +0x88) is opened (mode 3, version 1), seeked to index * 8, the
  // record read (its vf +8), closed; no data offset (+8 = -1): 0. A new
  // 0x10-byte list; the data file (name +0x48, type copied from +0x84:
  // 004350e0) opened (failing: the list destroyed and freed, 0), seeked to
  // the record's +4; then COMP_HISTORY records (0x28 bytes from their
  // pool, 0071d440; vf +8 of the part at +0xc reads) are added to the list
  // (007d1ca0 with flag 0), each followed by the next offset (u32) until it
  // equals the record's +8 or is -1. Every failure destroys both streams
  // and returns 0; success closes the data file and returns the list.
  def(0x007d3380, 1, 'u32', (R, t, idx) => {
    const m = R.m, E = R.sp, S = u32(E - 0x8a8);
    t = u32(t);
    const FS1 = u32(S + 0x460), FS2 = u32(S + 0x24), IX = u32(S + 0x10), NEXT = u32(S + 0x1c);
    at(R, u32(S - 4), 0x00401110, FS1);
    at(R, u32(S - 4), 0x00401110, FS2);
    m.w32(IX, 0x00becc2c); m.w32(u32(IX + 4), 0xffffffff); m.w32(u32(IX + 8), 0xffffffff);
    const destroy = () => {
      m.w32(IX, 0x00ab534c);
      at(R, u32(S - 4), 0x00401170, FS2);
      at(R, u32(S - 4), 0x00401170, FS1);
      return 0;
    };
    if ((idx | 0) === -1) {
      m.w32(IX, 0x00ab534c);
      m.w32(FS2, 0x00ab5384);
      at(R, u32(S - 4), 0x00975390, FS2);
      m.w32(FS2, 0x00ab535c);
      m.w32(FS1, 0x00ab5384);
      at(R, u32(S - 4), 0x00975390, FS1);
      return 0;
    }
    const FT = u32(S - 0x1c);
    const open = (fs, name) => {
      m.w32(u32(S - 4), 0); m.w32(u32(S - 8), 1); m.w32(u32(S - 0xc), 3);
      m.w32(u32(S - 0x20), name); m.w32(u32(S - 0x24), t);
      m.w32(u32(S + 0x20), FT);                 // the frame's saved esp
      const sp = R.sp;
      R.sp = u32(S - 0x28);
      try { return R.call(0x009750a0, fs, t, name, FT, 3, 1, 0) & 0xff; } finally { R.sp = sp; }
    };
    m.w32(u32(S - 4), 0); m.w32(u32(S - 8), 1); m.w32(u32(S - 0xc), 3);
    m.w32(FT, 0x00ab534c); m.w32(FT, 0x00ab60ac);
    m.w32(u32(FT + 4), m.u32(u32(t + 0x88))); m.w32(u32(FT + 8), m.u32(u32(t + 0x8c))); m.w16(u32(FT + 0xc), m.u16(u32(t + 0x90)));
    if (!open(FS1, u32(t + 0xc))) return destroy();
    if (!(at(R, u32(S - 8), 0x00975440, FS1, u32(idx * 8)) & 0xff)) return destroy();
    if (!(vat(R, u32(S - 8), IX, 8, FS1) & 0xff)) return destroy();
    at(R, u32(S - 4), 0x00975390, FS1);
    if ((m.u32(u32(IX + 8)) | 0) === -1) return destroy();
    const L = u32(at(R, u32(S - 8), 0x009740c0, null, 0x10));
    if (!L) return destroy();
    m.w32(u32(S - 4), 0); m.w32(u32(S - 8), 1); m.w32(u32(S - 0xc), 3);
    m.w32(u32(L + 4), 0); m.w32(u32(L + 8), 0); m.w32(u32(L + 0xc), 0); m.w16(L, 0);
    at(R, u32(S - 0x24), 0x004350e0, FT, u32(t + 0x84));
    if (!open(FS2, u32(t + 0x48))) {
      at(R, u32(S - 4), 0x004ca380, L);
      at(R, u32(S - 8), 0x009740b0, null, L);
      return destroy();
    }
    const one = () => {
      const o = u32(at(R, u32(S - 8), 0x0071d440, null, 0x28));
      if (!o) return false;
      m.w32(u32(o + 0xc), 0x00ab534c);
      m.w32(o, 0x00c0c588);
      m.w32(u32(o + 0xc), 0x00c0c578);
      if (!(vat(R, u32(S - 8), u32(o + 0xc), 8, FS2) & 0xff)) return false;
      at(R, u32(S - 0xc), 0x007d1ca0, L, o, 0);
      return true;
    };
    if (!(at(R, u32(S - 8), 0x00975440, FS2, m.u32(u32(IX + 4))) & 0xff)) return destroy();
    if (!one()) return destroy();
    if (!(at(R, u32(S - 8), RD_U32, FS2, NEXT) & 0xff)) return destroy();
    if (m.u32(u32(IX + 4)) !== m.u32(u32(IX + 8))) {
      while ((m.u32(NEXT) | 0) !== -1) {
        if (!(at(R, u32(S - 8), 0x00975440, FS2, m.u32(NEXT)) & 0xff)) return destroy();
        if (!one()) return destroy();
        if (m.u32(NEXT) === m.u32(u32(IX + 8))) break;
        if (!(at(R, u32(S - 8), RD_U32, FS2, NEXT) & 0xff)) return destroy();
      }
    }
    at(R, u32(S - 4), 0x00975390, FS2);
    destroy();
    return L;
  });
  // 007d3f80 (the rule-group manager's +8; competition): the competition's
  // history (007d3380 on +0x33d8 with its +0x14); with a current record at
  // +0x10 it is added (flag 1) to that list, or to a new empty one. Returns
  // the list.
  def(0x007d3f80, 1, 'u32', (R, t, c) => {
    const m = R.m, E = R.sp;
    c = u32(c);
    let L = u32(at(R, u32(E - 0x10), 0x007d3380, u32(t + 0x33d8), m.u32(u32(c + 0x14))));
    if (!m.u32(u32(c + 0x10))) return L;
    if (!L) {
      const o = u32(at(R, u32(E - 0x10), 0x009740c0, null, 0x10));
      if (!o) return 0;
      m.w32(u32(o + 4), 0); m.w32(u32(o + 8), 0); m.w32(u32(o + 0xc), 0); m.w16(o, 0);
      L = o;
    }
    at(R, u32(E - 0x14), 0x007d1ca0, L, m.u32(u32(c + 0x10)), 1);
    return L;
  });
  // 007d4590 (competition): its history list through the rule-group manager
  // (009824d0 with the u8 at 00d0d30c, its +8: 007d3f80).
  def(0x007d4590, 0, 'u32', (R, c) => {
    const m = R.m, E = R.sp;
    const g = u32(at(R, u32(E - 0xc), 0x009824d0, null, m.u8(0x00d0d30c)));
    return at(R, u32(E - 0xc), 0x007d3f80, m.u32(u32(g + 8)), c);
  });
  // 007c3cc0 (competition statistics): counts how often each club appears
  // as the +0x18 of the competition's history records (007d4590): a sorted
  // local pointer array at E-0x1c (vftable 00c24a24; bsearch with 0071d170,
  // then 007db300 / vf +8 to insert with the count +0x98 reset) bumps each
  // club's +0x98; the list is destroyed (004ca380) and freed. The club with
  // the highest count (above the i8 +0x44) sets +0x44 and +0x48 (its +8).
  // The local array is freed (the free import). Returns whether +0x48 changed.
  // Its frame as the original's: the exception record, ebx, ebp, esi, edi.
  def(0x007c3cc0, 0, 'u32', B.keepRegs((R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x34);
    t = u32(t);
    const L = u32(E - 0x1c), KEY = u32(E - 0x24), TEB = 0x0efe0000;
    const teb = m.segments.some(g => g.base === TEB);
    m.w32(u32(E - 4), 0xffffffff); m.w32(u32(E - 8), 0x00a7a308);
    if (teb) { m.w32(u32(E - 0xc), m.u32(TEB)); m.w32(TEB, u32(E - 0xc)); }
    ['ebx', 'ebp', 'esi', 'edi'].forEach((k, n) => save(R, E - 0x28 - 4 * n, k));
    const hold = v => { R.regs = Object.assign({}, R.regs, v); };
    hold({ ebp: 0, edi: t });
    m.w32(u32(E - 0x18), 0); m.w16(u32(E - 0x14), 0); m.w32(L, 0x00c24a24); m.w16(u32(E - 0x10), 0);
    const old = m.u32(u32(t + 0x48));
    m.w32(u32(E - 4), 0);
    m.w32(u32(E - 0x20), old);
    const H = u32(at(R, u32(S - 4), 0x007d4590, m.u32(u32(t + 4))));
    hold({ ebx: H });
    if (H) {
      m.w32(u32(H + 0xc), m.u32(u32(H + 4)));
      for (;;) {
        const n = m.u32(u32(H + 0xc));
        if (!n) break;
        const it = m.u32(n);
        m.w32(u32(H + 0xc), m.u32(u32(n + 4)));
        if (!it) break;
        const club = m.u32(u32(it + 0x18));
        m.w32(KEY, club);
        if (!club) continue;
        const data = m.u32(u32(E - 0x18));
        let found = 0;
        if (data) found = at(R, u32(S - 0x18), 0x00a400a6, null, KEY, data, i16(m.u16(u32(E - 0x14))), 4, 0x0071d170);
        if (!found) {
          hold({ esi: club });
          const pos = at(R, u32(S - 0xc), 0x007db300, L, club, 0x0071d170) & 0xffff;
          vat(R, u32(S - 0xc), L, 8, club, pos);
          m.w32(u32(m.u32(KEY) + 0x98), 0);
        }
        const k = m.u32(KEY);
        m.w32(u32(k + 0x98), u32(m.u32(u32(k + 0x98)) + 1));
      }
      at(R, u32(S - 4), 0x004ca380, H);
      at(R, u32(S - 8), 0x009740b0, null, H);
    }
    for (let i = 0; i16(i) < i16(m.u16(u32(E - 0x14))); i++) {
      hold({ esi: i });
      const c = u32(vat(R, u32(S - 8), L, 0x24, i));
      m.w32(KEY, c);
      const n = m.u32(u32(c + 0x98)) | 0;
      if (n > i8(m.u8(u32(t + 0x44)))) {
        m.w8(u32(t + 0x44), n & 0xff);
        m.w32(u32(t + 0x48), m.u32(u32(c + 8)));
      }
    }
    const changed = m.u32(u32(t + 0x48)) !== m.u32(u32(E - 0x20)) ? 1 : 0;
    m.w32(L, 0x00c24a24);
    const d = m.u32(u32(E - 0x18));
    if (d) { R.free(d); m.w32(u32(E - 0x18), 0); }   // the free import [00ab51dc]
    m.w16(u32(E - 0x14), 0); m.w16(u32(E - 0x10), 0); m.w32(L, 0x00af2bc0);
    if (teb) m.w32(TEB, m.u32(u32(E - 0xc)));
    return changed;
  }));
  // 007c5190 COMP_STATS constructor (competition): vftables and empty
  // arrays, the two big records at +0x44 and +0x308 built (006e5b70) and
  // reset (007bc510), +0x5cc = -1, +0x5d0 list, +0x5e0 .. +0x640 zero, +4 =
  // the competition, +0x28 / +0x3f / +0x40 zero, +0x42 / +0x43 = 0xfe, the
  // 22 bytes from +0x29 zero; then the champion counts (007c3cc0).
  def(0x007c5190, 1, 'u32', (R, t, c) => {
    const m = R.m, E = R.sp, S = u32(E - 0x20);
    t = u32(t);
    m.w32(u32(E - 0x10), t);
    m.w32(t, 0x00c24c60);
    m.w32(u32(t + 0xc), 0); m.w32(u32(t + 0x10), 0); m.w32(u32(t + 0x14), 0);
    m.w32(u32(t + 8), 0x00c24b94);
    m.w32(u32(t + 0x1c), 0); m.w16(u32(t + 0x20), 0); m.w16(u32(t + 0x24), 0);
    m.w32(u32(t + 0x18), 0x00c24bc4);
    at(R, u32(S - 4), 0x006e5b70, u32(t + 0x44));
    at(R, u32(S - 4), 0x006e5b70, u32(t + 0x308));
    m.w32(u32(t + 0x5cc), 0xffffffff);
    m.w32(u32(t + 0x5d4), 0); m.w16(u32(t + 0x5d8), 0); m.w16(u32(t + 0x5dc), 0);
    m.w32(u32(t + 0x5d0), 0x00c24c2c);
    for (let o = 0x5e0; o <= 0x640; o += 4) m.w32(u32(t + o), 0);
    m.w32(u32(t + 4), c);
    m.w8(u32(t + 0x28), 0); m.w8(u32(t + 0x3f), 0); m.w16(u32(t + 0x40), 0);
    at(R, u32(S - 4), 0x007bc510, u32(t + 0x44));
    at(R, u32(S - 4), 0x007bc510, u32(t + 0x308));
    m.w8(u32(t + 0x42), 0xfe); m.w8(u32(t + 0x43), 0xfe);
    m.fill(u32(t + 0x29), 0x16, 0);
    at(R, u32(S - 4), 0x007c3cc0, t);
    return t;
  });

  // -- European coefficient records ----------------------------------------------------------
  // 00802d80 (stream): a nation reference (00419130 with 00d54ef4) at +0,
  // u8 +4 .. +7, +8, +9, +0xa .. +0xc, a float +0x10 (009742a0), u16 +0x14,
  // u8 +0x16 .. +0x1a. True.
  def(0x00802d80, 1, 'u8', (R, t, s) => {
    const m = R.m, S = u32(R.sp - 0x10);
    t = u32(t);
    at(R, u32(S - 0x10), 0x00419130, DB, t, s, m.u32(0x00d54ef4));
    const list = [];
    for (let o = 4; o <= 0xc; o++) list.push(['b', o]);
    reads(R, S, s, t, list);
    at(R, u32(S - 8), 0x009742a0, s, u32(t + 0x10));
    const l2 = [['w', 0x14]];
    for (let o = 0x16; o <= 0x1a; o++) l2.push(['b', o]);
    return lowByte(reads(R, S, s, t, l2), 1);
  });
  // T_STREAM_DEL_ARRAY vf2 readers with a u16 count read into the stream
  // argument's slot (S = E-0x10 once the loop registers are pushed)
  function delArrayU16(R, t, s, size, item) {
    const m = R.m, E = R.sp, S = u32(E - 0x10);
    s = u32(s);
    const r = at(R, u32(E - 0x10), RD_U16, s, u32(E + 4));
    if ((r & 0xff) === 0) return r;
    for (let k = 0; i16(k) < i16(m.u16(u32(E + 4))); k = (k + 1) & 0xffff) {
      const o = u32(at(R, u32(S - 8), 0x009740c0, null, size));
      if (!o) return 0;
      if (!item(o, S)) return 0;
      vat(R, u32(S - 8), m.u32(u32(t + 4)), 4, o);
    }
    return 1;
  }
  // 00803180 (stream): u16 count; 0x1c-byte records (00802d80).
  def(0x00803180, 1, 'u8', (R, t, s) =>
    delArrayU16(R, t, s, 0x1c, (o, S) => (at(R, u32(S - 8), 0x00802d80, o, s) & 0xff) !== 0));
  // 008031f0 (stream): u16 count; 0xc-byte records: a club reference
  // (0073bbe0) at +0, u8 +4, a nation reference (00419130) at +8.
  def(0x008031f0, 1, 'u8', (R, t, s) =>
    delArrayU16(R, t, s, 0xc, (o, S) =>
      (at(R, u32(S - 0xc), 0x0073bbe0, DB, o, s) & 0xff) !== 0 &&
      (at(R, u32(S - 8), RD_U8, s, u32(o + 4)) & 0xff) !== 0 &&
      (at(R, u32(S - 0x10), 0x00419130, DB, u32(o + 8), s, R.m.u32(0x00d54ef4)) & 0xff) !== 0));
  // 00803b60 (pointer array {+4 data, +8 i16 count, +0xc u16 capacity};
  // value): a full array grows by 55 (00401050); the value appended.
  // Returns the new count - 1.
  def(0x00803b60, 1, 'u32', (R, t, v) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    let cap = m.u16(u32(t + 0xc));
    if (m.u16(u32(t + 8)) === cap) {
      cap = (cap + 0x37) & 0xffff;
      m.w16(u32(t + 0xc), cap);
      m.w32(u32(t + 4), at(R, u32(E - 0x10), REALLOC, HEAP, m.u32(u32(t + 4)), u32(i16(cap) * 4)));
    }
    m.w32(u32(m.u32(u32(t + 4)) + i16(m.u16(u32(t + 8))) * 4), v);
    m.w16(u32(t + 8), (m.u16(u32(t + 8)) + 1) & 0xffff);
    return u32(i16(m.u16(u32(t + 8))) - 1);
  });

  // 007ff3a0 EUR_COEFFICIENT_SETUP read (stream): the two records at +0x18
  // and +0x24 (vf +0x10), the date pair parts at +0x30 and +0x40 through
  // two local views (vftables 00c28494, 00c284a4 at E-0x1c, E-0x14: vf
  // +8), three club references (0073bbe0) at +0x50, +0x54, +0x58; false
  // at the first that fails; then the seedings (008b7a90).
  def(0x007ff3a0, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, S = u32(E - 0x24);
    t = u32(t); s = u32(s);
    m.w32(u32(E - 0x1c), 0x00c28494); m.w32(u32(E - 0x18), u32(t + 0x30));
    m.w32(u32(E - 0x14), 0x00c284a4); m.w32(u32(E - 0x10), u32(t + 0x40));
    let r = vat(R, u32(S - 8), u32(t + 0x18), 0x10, s);
    if ((r & 0xff) === 0) return lowByte(r, 0);
    r = vat(R, u32(S - 8), u32(t + 0x24), 0x10, s);
    if ((r & 0xff) === 0) return lowByte(r, 0);
    r = vat(R, u32(S - 8), u32(E - 0x1c), 8, s);
    if ((r & 0xff) === 0) return lowByte(r, 0);
    r = vat(R, u32(S - 8), u32(E - 0x14), 8, s);
    if ((r & 0xff) === 0) return lowByte(r, 0);
    for (const o of [0x50, 0x54, 0x58]) {
      r = at(R, u32(S - 0xc), 0x0073bbe0, DB, u32(t + o), s);
      if ((r & 0xff) === 0) return lowByte(r, 0);
    }
    return at(R, u32(S - 8), 0x008b7a90, t, s);
  });
  // 005dbfa0 (array {+4 data, i8 +8 count, i8 +0xc capacity}; value,
  // index byte, unused): an index below the count replaces the slot; one at
  // or past the capacity grows it in steps of 10 (00401050, the new slots
  // past the count zeroed); then the value goes in and the count becomes
  // the index + 1.
  def(0x005dbfa0, 3, null, (R, t, v, idx) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const b = i8(idx);
    if (b < i8(m.u8(u32(t + 8)))) { m.w32(u32(m.u32(u32(t + 4)) + b * 4), v); return 0; }
    let cap = m.u8(u32(t + 0xc));
    if (b >= i8(cap)) {
      let d = cap;
      do d = (d + 10) & 0xff; while (b >= i8(d));
      m.w8(u32(t + 0xc), d);
      const p = u32(at(R, u32(E - 0x1c), REALLOC, HEAP, m.u32(u32(t + 4)), u32(i8(d) * 4)));
      const n = i8(m.u8(u32(t + 8)));
      m.w32(u32(t + 4), p);
      if (i8(d) - n) m.fill(u32(p + n * 4), u32((i8(d) - n) * 4), 0);
    }
    m.w32(u32(m.u32(u32(t + 4)) + b * 4), v);
    m.w8(u32(t + 8), (b + 1) & 0xff);
    return 0;
  });
  // 007fd520 (a fixture rule): its index byte (+3) negative, or a different
  // rule already at that index of the list at 00d55708 (vf +0x24; the
  // index byte goes into the low byte of the entry push's slot, which is
  // passed whole): an error logged; else it goes in there (005dbfa0).
  def(0x007fd520, 0, null, (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 8);
    t = u32(t);
    m.w32(u32(E - 4), t);
    const ix = m.u8(u32(t + 3));
    if (i8(ix) < 0) { at(R, u32(S - 0x10), LOG_ERROR, null, 1, 0x00c27e30, 0); return 0; }
    if (i8(ix) < i8(m.u8(0x00d55710))) {
      m.w8(u32(E - 4), ix);
      if (vat(R, u32(S - 8), 0x00d55708, 0x24, m.u32(u32(E - 4)))) {
        m.w8(u32(E - 4), m.u8(u32(t + 3)));
        if (u32(vat(R, u32(S - 8), 0x00d55708, 0x24, m.u32(u32(E - 4)))) !== t) {
          at(R, u32(S - 0x10), LOG_ERROR, null, 1, 0x00c27de0, 0);
          return 0;
        }
      }
    }
    return at(R, u32(S - 0x10), 0x005dbfa0, 0x00d55708, t, m.u8(u32(t + 3)), 1);
  });
  // 007fd5f0 (a1 .. a8): a date (local at E-0x14: 009773e0 with a4, a5, a6
  // and a3 sign-extended into ax: the eax pushed keeps the high half of
  // the old fs:[0]); a new 0xc-byte record: +0 a1, +2 the date's day
  // number from 00d556ec (00975ee0), +4 a2, +5 a7, +8 a8; added to this
  // +0x10 (vf +4) and registered (007fd520).
  def(0x007fd5f0, 8, null, (R, t, a1, a2, a3, a4, a5, a6, a7, a8) => {
    const m = R.m, E = R.sp, S = u32(E - 0x1c);
    t = u32(t);
    const D = u32(E - 0x14);
    m.w32(D, 0x00ab53bc);
    const ax = u32((m.u32(0x0efe0000) & 0xffff0000) | (i8(a3) & 0xffff));
    at(R, u32(S - 0x14), 0x009773e0, D, a4, a5, a6, ax);
    const o = u32(at(R, u32(S - 8), 0x009740c0, null, 0xc));
    if (!o) return 0;
    m.w32(u32(o + 8), 0);
    m.w8(o, a1 & 0xff);
    const r = at(R, u32(S - 8), 0x00975ee0, D, 0x00d556ec);
    m.w16(u32(o + 2), r & 0xffff);
    m.w32(u32(o + 8), a8);
    m.w8(u32(o + 4), a2 & 0xff);
    m.w8(u32(o + 5), a7 & 0xff);
    vat(R, u32(S - 8), u32(t + 0x10), 4, o);
    return at(R, u32(S - 4), 0x007fd520, t);
  });
  // 00803f70 (cdecl: flag byte, rules): the rules' +0x21 gets bit 0; with
  // the flag: 007fcef0 with 2000, a new 0x10-byte object (00434a50) as
  // +0x1c with its +0xc = 4, +2 = 1, +3 = 0, and three fixture rules
  // (007fd5f0).
  def(0x00803f70, 2, null, (R, _c, flag, r) => {
    const m = R.m, E = R.sp;
    r = u32(r);
    m.w8(u32(r + 0x21), m.u8(u32(r + 0x21)) | 1);
    if (!(flag & 0xff)) return 0;
    at(R, u32(E - 0xc), 0x007fcef0, null, 0x7d0);
    m.w32(u32(E - 8), 0x7d0);
    const o = u32(at(R, u32(E - 0x10), 0x009740c0, null, 0x10));
    if (!o) return 0;
    const x = u32(at(R, u32(E - 8), 0x00434a50, o));
    if (!x) return 0;
    m.w8(u32(x + 0xc), 4);
    m.w32(u32(r + 0x1c), x);
    m.w8(u32(r + 2), 1); m.w8(u32(r + 3), 0);
    at(R, u32(E - 0x28), 0x007fd5f0, r, 0x19, 0, 6, 4, 7, 0x7d0, 1, 0);
    at(R, u32(E - 0x28), 0x007fd5f0, r, 0x19, 0, 6, 1, 8, 0x7d0, 0, 0);
    return at(R, u32(E - 0x28), 0x007fd5f0, r, 0x19, 3, 4, 7, 1, 0x7d1, 0, 0);
  });

  // -- COMP_TO_SETUP parts and settings arrays ---------------------------------------------
  // 007a5f80 (stream): a club reference (0073bbe0) into the stream
  // argument's slot, kept at +4; u8 +8. True.
  def(0x007a5f80, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, S = u32(E - 8);
    t = u32(t); s = u32(s);
    at(R, u32(S - 0xc), 0x0073bbe0, DB, u32(E + 4), s);
    m.w32(u32(t + 4), m.u32(u32(E + 4)));
    return lowByte(at(R, u32(S - 8), RD_U8, s, u32(t + 8)), 1);
  });
  // 007a7ea0 (array of 12-byte records {+4 data, +8 i16 count}; the record
  // by value): resized to count + 1 (007a7be0, no zeroing), the record
  // copied in, the count grown. Returns the new count - 1.
  def(0x007a7ea0, 3, 'u32', (R, t, a, b, c) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    at(R, u32(E - 0x1c), 0x007a7be0, t, (m.u16(u32(t + 8)) + 1) & 0xffff, 0);
    const p = u32(m.u32(u32(t + 4)) + i16(m.u16(u32(t + 8))) * 12);
    m.w32(p, a); m.w32(u32(p + 4), b); m.w32(u32(p + 8), c);
    m.w16(u32(t + 8), (m.u16(u32(t + 8)) + 1) & 0xffff);
    return u32(i16(m.u16(u32(t + 8))) - 1);
  });
  // 007a8a30 (pointer array {+0 vftable, +4 data, i8 +8 count}; value,
  // index byte, drop flag): an index below the count replaces the slot
  // (with the flag, the old one dropped first: vf +0x28 with the slot's
  // address); else the array is resized to index + 1 (007a78a0 with 1; the
  // pushed ebx keeps the caller's high bytes, unknown here) and the count
  // becomes index + 1.
  def(0x007a8a30, 3, null, (R, t, v, idx, flag) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const b = i8(idx);
    if (b < i8(m.u8(u32(t + 8)))) {
      if (flag & 0xff) vat(R, u32(E - 0x10), t, 0x28, u32(m.u32(u32(t + 4)) + b * 4));
      m.w32(u32(m.u32(u32(t + 4)) + b * 4), v);
      return 0;
    }
    const n = (idx + 1) & 0xff;
    at(R, u32(E - 0x14), 0x007a78a0, t, n, 1);
    m.w32(u32(m.u32(u32(t + 4)) + b * 4), v);
    m.w8(u32(t + 8), n);
    return 0;
  });
  // 007e17d0 (stream): u8 +0 .. +4, +6, +0xd, +0xe, +7, +8, and from
  // version 12 (the i8 at 00d247f4) +9. True.
  def(0x007e17d0, 1, 'u8', (R, t, s) => {
    const m = R.m, S = u32(R.sp - 8);
    t = u32(t);
    let r = reads(R, S, s, t, [0, 1, 2, 3, 4, 6, 0xd, 0xe, 7, 8].map(o => ['b', o]));
    if (i8(m.u8(0x00d247f4)) >= 0xc) r = at(R, u32(S - 8), RD_U8, s, u32(t + 9));
    return lowByte(r, 1);
  });
  // 007e5ea0 (array of 10-byte records {+4 data, i8 +8 count}; new count
  // byte, zero flag): reallocated; with the flag the records past the old
  // count are zeroed.
  def(0x007e5ea0, 2, null, (R, t, n, z) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const c = i8(n);
    const p = u32(at(R, u32(E - 0x18), REALLOC, HEAP, m.u32(u32(t + 4)), u32(c * 10)));
    m.w32(u32(t + 4), p);
    if (z & 0xff) {
      const old = i8(m.u8(u32(t + 8)));
      if (c - old) m.fill(u32(p + old * 10), u32((c - old) * 10), 0);
    }
    return 0;
  });
  // 007e5e50 (that array; a 10-byte record by value): resized to count + 1
  // (no zeroing), the record copied in, the count grown. Returns the new
  // count - 1.
  def(0x007e5e50, 3, 'u32', (R, t, a, b, c) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    at(R, u32(E - 0x10), 0x007e5ea0, t, (m.u8(u32(t + 8)) + 1) & 0xff, 0);
    const p = u32(m.u32(u32(t + 4)) + i8(m.u8(u32(t + 8))) * 10);
    m.w32(p, a); m.w32(u32(p + 4), b); m.w16(u32(p + 8), c & 0xffff);
    const k = (m.u8(u32(t + 8)) + 1) & 0xff;
    m.w8(u32(t + 8), k);
    return u32(k - 1);
  });

  // 007b8c40 (a competition list): 007f16b0 with (0, 0), then its own
  // vftable 00c215e4. Returns this.
  def(0x007b8c40, 0, 'u32', (R, t) => {
    t = u32(t);
    at(R, u32(R.sp - 0x10), 0x007f16b0, t, 0, 0);
    R.m.w32(t, 0x00c215e4);
    return t;
  });
  // 0052ffe0 (pointer array {+4 data, +8 i16 count, +0xc u16 capacity};
  // value): a full array grows by 30 (00401050); the value appended.
  // Returns the new count - 1.
  def(0x0052ffe0, 1, 'u32', (R, t, v) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    let cap = m.u16(u32(t + 0xc));
    if (m.u16(u32(t + 8)) === cap) {
      cap = (cap + 0x1e) & 0xffff;
      m.w16(u32(t + 0xc), cap);
      m.w32(u32(t + 4), at(R, u32(E - 0x10), REALLOC, HEAP, m.u32(u32(t + 4)), u32(i16(cap) * 4)));
    }
    m.w32(u32(m.u32(u32(t + 4)) + i16(m.u16(u32(t + 8))) * 4), v);
    m.w16(u32(t + 8), (m.u16(u32(t + 8)) + 1) & 0xffff);
    return u32(i16(m.u16(u32(t + 8))) - 1);
  });
  // 008b6bc0 (seeding entry; stream): u8 +4, then the part at +8 (vf +8).
  // eax 1, or 0 at the first that fails.
  def(0x008b6bc0, 1, 'u32', (R, t, s) => {
    const S = u32(R.sp - 8);
    t = u32(t);
    if (!(at(R, u32(S - 8), RD_U8, s, u32(t + 4)) & 0xff)) return 0;
    if (!(vat(R, u32(S - 8), u32(t + 8), 8, s) & 0xff)) return 0;
    return 1;
  });
  // 008b72a0 (seeding entry; stream): u8 +4, then a club reference
  // (0073bbe0) at +8. eax 1, or 0 at the first that fails.
  def(0x008b72a0, 1, 'u32', (R, t, s) => {
    const S = u32(R.sp - 8);
    t = u32(t);
    if (!(at(R, u32(S - 8), RD_U8, s, u32(t + 4)) & 0xff)) return 0;
    if (!(at(R, u32(S - 0xc), 0x0073bbe0, DB, u32(t + 8), s) & 0xff)) return 0;
    return 1;
  });
  // W1-Z1 (reached on other saves only): records whose vf2 (stream) is a
  // run of reads at fixed offsets, eax 1, or 0 at the first that fails
  // (esi = this, edi = stream, pushed after entry). Kinds: b u8, w u16,
  // d u32, r a reference (0073bbe0 on the database), R one by 0073bf10.
  const readRun = list => (R, t, s) => {
    const E = R.sp, S = u32(E - 8);
    t = u32(t);
    // the caller's esi and edi, where known (0080fd10's loop counter is
    // read back from the esi slot as the upper half of a record word)
    save(R, E - 4, 'esi'); save(R, E - 8, 'edi');
    for (const [k, o] of list) {
      const r = k === 'r' || k === 'R' ? at(R, u32(S - 0xc), k === 'r' ? 0x0073bbe0 : 0x0073bf10, DB, u32(t + o), s)
        : at(R, u32(S - 8), k === 'b' ? RD_U8 : k === 'w' ? RD_U16 : RD_U32, s, u32(t + o));
      if (!(r & 0xff)) return 0;
    }
    return 1;
  };
  // the settings records of types 8, 9 and 10 (vftables 00c26b84,
  // 00c26b9c, 00c26bb4)
  def(0x008b70b0, 1, 'u32', readRun([['b', 4], ['b', 5], ['r', 8]]));
  def(0x008b7150, 1, 'u32', readRun([['b', 4], ['r', 8], ['b', 0xc]]));
  def(0x008b7200, 1, 'u32', readRun([['b', 4], ['b', 5], ['r', 8], ['b', 0xc]]));
  // 00818c30 (five u8 at +4 .. +8) and 0080eb40 (u16 +4, u32 +8, u8 +0xc)
  def(0x00818c30, 1, 'u32', readRun([['b', 4], ['b', 5], ['b', 6], ['b', 7], ['b', 8]]));
  def(0x0080eb40, 1, 'u32', readRun([['w', 4], ['d', 8], ['b', 0xc]]));
  // 00818b70 (three u8 at +4 .. +6)
  def(0x00818b70, 1, 'u32', readRun([['b', 4], ['b', 5], ['b', 6]]));
  // the league fate actions of settings types 6, 7, 12 and 13 (vftables
  // 00c26b54, 00c26b6c, 00c26bec, 00c2713c)
  def(0x008b6db0, 1, 'u32', readRun([['b', 4], ['r', 8], ['b', 0xc], ['b', 0xd], ['b', 0xe]]));
  def(0x008b6eb0, 1, 'u32', readRun([['b', 4], ['b', 5], ['r', 8], ['b', 0xc], ['b', 0xd], ['b', 0xe]]));
  def(0x008b7330, 1, 'u32', readRun([['b', 4], ['R', 8]]));
  def(0x008b6fd0, 1, 'u32', readRun([['b', 4], ['b', 5], ['r', 8], ['r', 0xc], ['b', 0x10], ['b', 0x11], ['b', 0x12]]));
  // 008125c0 (a 16-byte array {+4 data, +8 i16 count}; a record of four
  // words by value): room for count + 1 (00812640 with the u16 count + 1,
  // not cleared), the four words stored at the count, the count raised.
  // Returns the old count (i16). The SEH frame is not written.
  def(0x008125c0, 4, 'u32', (R, t, a, b, c, d) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    m.w32(u32(E - 4), 0);
    at(R, u32(E - 0x1c), 0x00812640, t, (m.u16(u32(t + 8)) + 1) & 0xffff, 0);
    const e = u32(m.u32(u32(t + 4)) + i16(m.u16(u32(t + 8))) * 0x10);
    m.w32(e, a); m.w32(u32(e + 4), b); m.w32(u32(e + 8), c); m.w32(u32(e + 0xc), d);
    const n = (m.u16(u32(t + 8)) + 1) & 0xffff;
    m.w16(u32(t + 8), n);
    return u32(i16(n) - 1);
  });
  // W1-Z1 (reached on one other save only, from 007bba00 of leg J3): the
  // RESULT records. 005ea110: the fixture base (007b24f0), vftable
  // 00beeff8, bytes +0x68 .. +0x6c and +0x6e .. +0x72 0xff, +0x6d and
  // +0x73 0, +0x64 -1. Returns this.
  def(0x005ea110, 0, 'u32', (R, t) => {
    const m = R.m;
    t = u32(t);
    at(R, u32(R.sp - 8), 0x007b24f0, t);
    m.w32(t, 0x00beeff8);
    for (const o of [0x6c, 0x6b, 0x6a, 0x69, 0x68]) m.w8(u32(t + o), 0xff);
    m.w8(u32(t + 0x6d), 0);
    for (const o of [0x72, 0x71, 0x70, 0x6f, 0x6e]) m.w8(u32(t + o), 0xff);
    m.w8(u32(t + 0x73), 0);
    m.w32(u32(t + 0x64), 0xffffffff);
    return t;
  });
  // 007b4790 RESULT vf2 (stream): u32 +0x64, u8 +0x68 .. +0x73 (results
  // not looked at), then the fixture part (007b4600), whose eax it returns.
  def(0x007b4790, 1, 'u8', (R, t, s) => {
    const E = R.sp, C = u32(E - 0x14);
    t = u32(t);
    at(R, C, RD_U32, s, u32(t + 0x64));
    for (let o = 0x68; o <= 0x73; o++) at(R, C, RD_U8, s, u32(t + o));
    return at(R, C, 0x007b4600, t, s);
  });
  // 007b04b0 (a linked list {+0 u16 count, +4 head, +8 tail}; value,
  // flag): a new 0xc-byte node (007afeb0 with value, flag) appended: the
  // first becomes the head, a later one is linked after the tail (tail +4
  // = node, node +8 = old tail). A null node returns 0 (the count is not
  // raised). Else the count is raised, the tail is the node, and eax is
  // the node's first word. SEH state words at E - 4 as in the original.
  def(0x007b04b0, 2, 'u32', (R, t, v, flag) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const first = m.u16(t) === 0;
    const p = u32(at(R, u32(E - 0x1c), 0x009740c0, null, 0xc));
    m.w32(u32(E - 0x10), p);
    m.w32(u32(E - 4), first ? 0 : 1);
    const nd = p ? u32(at(R, u32(E - 0x20), 0x007afeb0, p, v, flag)) : 0;
    let node;
    if (first) {
      m.w32(u32(t + 4), nd);
      if (!nd) return 0;
      node = nd;
    } else {
      m.w32(u32(m.u32(u32(t + 8)) + 4), nd);
      const c = m.u32(u32(m.u32(u32(t + 8)) + 4));
      if (!c) return 0;
      m.w32(u32(c + 8), m.u32(u32(t + 8)));
      node = m.u32(u32(m.u32(u32(t + 8)) + 4));
    }
    m.w16(t, (m.u16(t) + 1) & 0xffff);
    m.w32(u32(t + 8), node);
    return m.u32(node);
  });
  // 007afeb0 (a list node {+0 item, +4 next, +8 prev}; value, flag): next
  // and prev cleared; flag byte 0: the item is the value; else a new
  // RESULT (0x74 bytes, 005ea110) that copies the value (007b1af0) is the
  // item (a null new: item 0). Returns this.
  def(0x007afeb0, 2, 'u32', (R, t, v, flag) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    m.w32(u32(t + 8), 0);
    m.w32(u32(t + 4), 0);
    if ((flag & 0xff) === 0) { m.w32(t, v); return t; }
    const p = u32(at(R, u32(E - 0x18), 0x009740c0, null, 0x74));
    m.w32(u32(E - 4), 0);
    const o = p ? u32(at(R, u32(E - 0x14), 0x005ea110, p)) : 0;
    m.w32(u32(E - 4), 0xffffffff);
    m.w32(t, o);
    if (o) at(R, u32(E - 0x18), 0x007b1af0, o, v);
    return t;
  });
  // 00812640 (the same array; count i16, clear byte): the data
  // reallocated to count * 16 bytes (00401050 on the heap object
  // 00eecc70); with clear set, the records from the old count up to the
  // new one zeroed (rep stosd / stosb). The count is not changed.
  def(0x00812640, 2, null, (R, t, n, clear) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const k = i16(n);
    const p = u32(at(R, u32(E - 0x14), REALLOC, HEAP, m.u32(u32(t + 4)), u32(k << 4)));
    m.w32(u32(t + 4), p);
    if ((clear & 0xff) === 0) return p;
    const old = i16(m.u16(u32(t + 8)));
    if (k - old === 0) return p;
    if (k - old < 0) throw new Error('00812640: shrinking with clear set (the original clears past the block)');
    m.fill(u32(p + (old << 4)), u32((k - old) << 4), 0);
    return p;
  });

  // -- seeding rules ------------------------------------------------------------------------
  const VER = () => 0x00d247f4;                 // the i8 data version of the load
  // 008b9670 (stream): u8 +4; from version 7 u8 +5, before it +5 = 2.
  def(0x008b9670, 1, 'u8', (R, t, s) => {
    const m = R.m, S = u32(R.sp - 8);
    t = u32(t);
    let r = at(R, u32(S - 8), RD_U8, s, u32(t + 4));
    if (!(r & 0xff)) return lowByte(r, 0);
    if (i8(m.u8(VER())) < 7) { m.w8(u32(t + 5), 2); return lowByte(r, 1); }
    r = at(R, u32(S - 8), RD_U8, s, u32(t + 5));
    return lowByte(r, (r & 0xff) ? 1 : 0);
  });
  // the seeding rules below: before version 7 a u8 +8, from it +8 = -1
  function seedHead(R, t, s, S) {
    const m = R.m;
    if (i8(m.u8(VER())) >= 7) { m.w8(u32(t + 8), 0xff); return true; }
    return (at(R, u32(S - 8), RD_U8, s, u32(t + 8)) & 0xff) !== 0;
  }
  function seedTail(R, t, s, S) {
    const r = at(R, u32(S - 8), 0x008b9670, t, s);
    return lowByte(r, (r & 0xff) ? 1 : 0);
  }
  // 008b9710 (stream): the head, the part at +0xc (vf +8), 008b9670.
  def(0x008b9710, 1, 'u8', (R, t, s) => {
    const S = u32(R.sp - 8);
    t = u32(t);
    if (!seedHead(R, t, s, S)) return 0;
    if (!(vat(R, u32(S - 8), u32(t + 0xc), 8, s) & 0xff)) return 0;
    return seedTail(R, t, s, S);
  });
  // 008b98d0 (stream): the head, a club reference at +0xc, u8 +0x10,
  // 008b9670.
  def(0x008b98d0, 1, 'u8', (R, t, s) => {
    const S = u32(R.sp - 8);
    t = u32(t);
    if (!seedHead(R, t, s, S)) return 0;
    if (!(at(R, u32(S - 0xc), 0x0073bbe0, DB, u32(t + 0xc), s) & 0xff)) return 0;
    if (!(at(R, u32(S - 8), RD_U8, s, u32(t + 0x10)) & 0xff)) return 0;
    return seedTail(R, t, s, S);
  });
  // 008b9980 (stream): the head, a club reference at +0xc, 008b9670.
  def(0x008b9980, 1, 'u8', (R, t, s) => {
    const S = u32(R.sp - 8);
    t = u32(t);
    if (!seedHead(R, t, s, S)) return 0;
    if (!(at(R, u32(S - 0xc), 0x0073bbe0, DB, u32(t + 0xc), s) & 0xff)) return 0;
    return seedTail(R, t, s, S);
  });
  // W1-Z1 (reached on other saves only): the cup fate actions of settings
  // types 52 and 55 (vftables 00c28bb8, 00c28b5c).
  // 008b97d0 (stream): the head, a club reference at +0xc, u8 +0x10,
  // +0x11, +0x12; before version 7 one more u8, read into the stream
  // argument's own slot (E + 4); then 008b9670.
  def(0x008b97d0, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, S = u32(E - 8);
    t = u32(t);
    if (!seedHead(R, t, s, S)) return 0;
    if (!(at(R, u32(S - 0xc), 0x0073bbe0, DB, u32(t + 0xc), s) & 0xff)) return 0;
    for (const o of [0x10, 0x11, 0x12]) if (!(at(R, u32(S - 8), RD_U8, s, u32(t + o)) & 0xff)) return 0;
    if (i8(m.u8(VER())) < 7 && !(at(R, u32(S - 8), RD_U8, s, u32(E + 4)) & 0xff)) return 0;
    return seedTail(R, t, s, S);
  });
  // 008b99d0 (stream): the head, a club reference at +0xc; from version 4
  // u8 +0x10 (a failed read returns its eax), before it +0x10 = 1; then
  // 008b9670.
  def(0x008b99d0, 1, 'u8', (R, t, s) => {
    const m = R.m, S = u32(R.sp - 8);
    t = u32(t);
    if (!seedHead(R, t, s, S)) return 0;
    if (!(at(R, u32(S - 0xc), 0x0073bbe0, DB, u32(t + 0xc), s) & 0xff)) return 0;
    if (i8(m.u8(VER())) >= 4) {
      const r = at(R, u32(S - 8), RD_U8, s, u32(t + 0x10));
      if (!(r & 0xff)) return r;
    } else m.w8(u32(t + 0x10), 1);
    return seedTail(R, t, s, S);
  });
  // 008bad60 (stream): the competition part (007bba00, leg J3); then each
  // stage of the array at +0x11c (count i8 +0x124; vf +0x24 by an index
  // kept in the low byte of the stream argument's slot, passed whole) reads
  // its extra part (vf +0xf8). True.
  def(0x008bad60, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp;
    t = u32(t); s = u32(s);
    const r = at(R, u32(E - 0x10), 0x007bba00, t, s);
    if (!(r & 0xff)) return r;
    const S = u32(E - 0x10);
    m.w8(u32(E + 4), 0);
    for (let b = 0; i8(b) < i8(m.u8(u32(t + 0x124))); ) {
      const st = u32(vat(R, u32(S - 8), u32(t + 0x11c), 0x24, m.u32(u32(E + 4))));
      vat(R, u32(S - 8), st, 0xf8, s);
      b = (b + 1) & 0xff;
      m.w8(u32(E + 4), b);
    }
    return 1;
  });

  // -- extra stage parts (vf +0xf8 of the stage kinds) ----------------------------------
  // 004fd420 (local pointer array {+0 vftable, +4 data, +8 / +0xc u16}
  // destructor; only on a failed read): the data freed (00a3ff52), the
  // counts cleared, vftable 00af2bc0.
  def(0x004fd420, 0, null, (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    m.w32(t, 0x00af7590);
    if (m.u32(u32(t + 4))) { at(R, u32(E - 0xc), 0x00a3ff52, null, m.u32(u32(t + 4))); m.w32(u32(t + 4), 0); }
    m.w16(u32(t + 8), 0); m.w16(u32(t + 0xc), 0);
    m.w32(t, 0x00af2bc0);
    return 0;
  });
  // 0088c830 (stream): a u16 count of competition references (0073bf10)
  // gathered into a local array (E-0x1c: data E-0x18, count E-0x14,
  // capacity E-0x10, growing by 30) that is then dropped; then two u16
  // counted lists of competition references added to +0x11c and +0x12c (vf
  // +4). The count is local E-0x2c, the reference E-0x28, the first loop's
  // counter E-0x24. A failed reference: the data freed (free import), false.
  def(0x0088c830, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, S = u32(E - 0x3c);
    t = u32(t); s = u32(s);
    const CNT = u32(E - 0x2c), REF = u32(E - 0x28), LA = u32(E - 0x1c);
    m.w32(u32(E - 0x20), t);
    m.w32(u32(E - 0x18), 0); m.w16(u32(E - 0x14), 0); m.w32(LA, 0x00af7590); m.w16(u32(E - 0x10), 0);
    let r = at(R, u32(S - 8), RD_U16, s, CNT);
    if (!(r & 0xff)) { at(R, u32(S - 4), 0x004fd420, LA); return lowByte(r, 0); }
    let data = 0, n = 0, cap = 0;
    const fail = () => { if (data) R.free(data); return 0; };
    m.w32(u32(E - 0x24), 0);
    if (i16(m.u16(CNT)) > 0) {
      for (;;) {
        if (!(at(R, u32(S - 0xc), 0x0073bf10, DB, REF, s) & 0xff)) return fail();
        const v = m.u32(REF);
        if (n === cap) {
          cap = (cap + 0x1e) & 0xffff;
          m.w16(u32(E - 0x10), cap);
          data = u32(at(R, u32(S - 0xc), REALLOC, HEAP, data, u32(i16(cap) * 4)));
          m.w32(u32(E - 0x18), data);
        }
        m.w32(u32(data + i16(n) * 4), v);
        n = (n + 1) & 0xffff;
        m.w16(u32(E - 0x14), n);
        const c = u32(m.u32(u32(E - 0x24)) + 1);
        m.w32(u32(E - 0x24), c);
        if (!(i16(c & 0xffff) < i16(m.u16(CNT)))) break;
      }
    }
    for (const off of [0x11c, 0x12c]) {
      if (!(at(R, u32(S - 8), RD_U16, s, CNT) & 0xff)) return fail();
      for (let k = 0; i16(k) < i16(m.u16(CNT)); k = (k + 1) & 0xffff) {
        if (!(at(R, u32(S - 0xc), 0x0073bf10, DB, REF, s) & 0xff)) return fail();
        vat(R, u32(S - 8), u32(t + off), 4, m.u32(REF));
      }
    }
    if (data) R.free(data);
    return 1;
  });
  // 0089e2f0 (stream): u8 +0x11c. True.
  def(0x0089e2f0, 1, 'u8', (R, t, s) =>
    lowByte(at(R, u32(R.sp - 8), RD_U8, s, u32(u32(t) + 0x11c)), 1));
  // u16 counted lists of competition references (0073bf10 into the slot
  // below the return address, which first holds this) added to a part
  // (vf +4); a failed reference is skipped. The count goes into the stream
  // argument's slot.
  function refList(R, t, s, S, off) {
    const m = R.m, E = R.sp;
    at(R, u32(S - 8), RD_U16, s, u32(E + 4));
    for (let k = 0; i16(k) < i16(m.u16(u32(E + 4))); k = (k + 1) & 0xffff) {
      if (at(R, u32(S - 0xc), 0x0073bf10, DB, u32(E - 4), s) & 0xff)
        vat(R, u32(S - 8), u32(t + off), 4, m.u32(u32(E - 4)));
    }
  }
  // 008a9fb0 (stream): u8 +0x11c; a reference list into +0x120. True.
  def(0x008a9fb0, 1, 'u8', (R, t, s) => {
    const E = R.sp, S = u32(E - 0x10);
    t = u32(t); s = u32(s);
    R.m.w32(u32(E - 4), t);
    at(R, u32(S - 8), RD_U8, s, u32(t + 0x11c));
    refList(R, t, s, S, 0x120);
    return 1;
  });
  // 008aa810 (stream): u8 +0x11c, +0x11d; reference lists into +0x120 and
  // +0x130. True.
  def(0x008aa810, 1, 'u8', (R, t, s) => {
    const E = R.sp, S = u32(E - 0x10);
    t = u32(t); s = u32(s);
    R.m.w32(u32(E - 4), t);
    at(R, u32(S - 8), RD_U8, s, u32(t + 0x11c));
    at(R, u32(S - 8), RD_U8, s, u32(t + 0x11d));
    refList(R, t, s, S, 0x120);
    refList(R, t, s, S, 0x130);
    return 1;
  });
  // 008aa920 (stream): u8 +0x11c, a competition reference at +0x120. eax 1,
  // or 0 at the first that fails.
  def(0x008aa920, 1, 'u32', (R, t, s) => {
    const S = u32(R.sp - 8);
    t = u32(t);
    if (!(at(R, u32(S - 8), RD_U8, s, u32(t + 0x11c)) & 0xff)) return 0;
    if (!(at(R, u32(S - 0xc), 0x0073bf10, DB, u32(t + 0x120), s) & 0xff)) return 0;
    return 1;
  });
  // 008ab4e0 (stream): u8 +0x11c; +0x11d = 0, and from version 17 read.
  def(0x008ab4e0, 1, 'u8', (R, t, s) => {
    const m = R.m, S = u32(R.sp - 8);
    t = u32(t);
    let r = at(R, u32(S - 8), RD_U8, s, u32(t + 0x11c));
    if (!(r & 0xff)) return lowByte(r, 0);
    m.w8(u32(t + 0x11d), 0);
    if (i8(m.u8(VER())) < 0x11) return lowByte(u32(t + 0x11d), 1);
    r = at(R, u32(S - 8), RD_U8, s, u32(t + 0x11d));
    return lowByte(r, (r & 0xff) ? 1 : 0);
  });

  // 008b5ea0 (stream): u32 +4, +8. eax 1, or 0 at the first that fails.
  def(0x008b5ea0, 1, 'u32', (R, t, s) => {
    const S = u32(R.sp - 8);
    t = u32(t);
    if (!(at(R, u32(S - 8), RD_U32, s, u32(t + 4)) & 0xff)) return 0;
    if (!(at(R, u32(S - 8), RD_U32, s, u32(t + 8)) & 0xff)) return 0;
    return 1;
  });
  // 007fe610 (a slot holding an object pointer): a held object is
  // destroyed (007fdac0) and freed. The slot keeps its value.
  def(0x007fe610, 1, null, (R, _c, slot) => {
    const m = R.m, E = R.sp;
    const o = m.u32(u32(slot));
    if (!o) return u32(slot);
    at(R, u32(E - 8), 0x007fdac0, o);
    return at(R, u32(E - 0xc), 0x009740b0, null, o);
  });

  // 00750000 (array of 8-byte records {+4 data, i8 +8 count}; the record
  // by value): resized to count + 1 (006248e0, no zeroing), the record
  // stored, the count grown. Returns the new count - 1. (No row in the W1
  // ledger: run under 0074ec60.)
  def(0x00750000, 2, 'u32', (R, t, a, b) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    if (R.regs && R.regs.esi !== undefined && R.regs.esi !== null) m.w32(u32(E - 4), R.regs.esi);
    m.w32(u32(E - 0x10), 0x00750012);
    withRegs(R, { esi: t }, () => at(R, u32(E - 0x10), 0x006248e0, t, (m.u8(u32(t + 8)) + 1) & 0xff, 0));
    const p = u32(m.u32(u32(t + 4)) + i8(m.u8(u32(t + 8))) * 8);
    m.w32(p, a); m.w32(u32(p + 4), b);
    const k = (m.u8(u32(t + 8)) + 1) & 0xff;
    m.w8(u32(t + 8), k);
    return u32(k - 1);
  });

  // -- W1-J4b: two virtual reads with no export entry ---------------------------------------
  // 0089d410 (stream; vf +0x98 of two competition classes under
  // 007bba00): one u8 into +0x11c; returns the read's eax as it is.
  def(0x0089d410, 1, 'u8', (R, t, s) => {
    const E = R.sp;
    return at(R, u32(E - 8), RD_U8, u32(s), u32(u32(t) + 0x11c));
  });
  // 008b6ad0 (stream; vf +8 of a league stage part under 007e5200): a
  // club reference (0073bbe0) into +4; on failure false. Before version
  // 0x12 (the i8 at 00d247f4) the bytes +8 and +9 are cleared, else each
  // is read as a u8 (false if one fails). True. The high bytes of eax
  // are the last callee's.
  def(0x008b6ad0, 1, 'u8', (R, t, s) => {
    const m = R.m, S = u32(R.sp - 8);
    t = u32(t); s = u32(s);
    let r = at(R, u32(S - 0xc), 0x0073bbe0, DB, u32(t + 4), s);
    if (!(r & 0xff)) return lowByte(r, 0);
    if (i8(m.u8(0x00d247f4)) < 0x12) {
      m.w8(u32(t + 9), 0); m.w8(u32(t + 8), 0);
      return lowByte(r, 1);
    }
    r = at(R, u32(S - 8), RD_U8, s, u32(t + 8));
    if (!(r & 0xff)) return lowByte(r, 0);
    r = at(R, u32(S - 8), RD_U8, s, u32(t + 9));
    return lowByte(r, r & 0xff ? 1 : 0);
  });

  // the top-level steps read stack bytes their callees leave behind (the
  // dead stack below the caller's frame is the original's, not filled)
  SPEC[0x007aa150].keepDead = SPEC[0x007f9e00].keepDead = true;

  const api = { PORTS: P, SPEC };
  if (node && module.exports) module.exports = api;
  else root.CMGameRulesFiles = api;
})(this);
