// W1-Z10: block b6 of the match-day set-up (tools/game-oracle/w1z5-blocks.tsv),
// root 0061c430: the fixtures of a date range, handled one by one. For each
// fixture, both sides' squads are set up for the day (006dd2d0, with block
// b5's 006dc7b0 underneath); then every manager of the static list 00d518f4
// is checked against the fixture (directly, by his club, or through
// 006077e0) and noted (00617c30); each competition is visited once per call
// for the managers that follow it (00618c30). When something was noted, the
// range is widened by 0x69 and the next part handled by a recursive call.
// Ported from cm0304.exe 4.1.5; only save 2007-205 reaches it (the D2 step
// 0043cb6e/0061c970#1). Replaces the guard of game-load.js's earlier port
// (it stopped at "fixtures to handle"); the path without fixtures is the
// same as before.
//
// Conventions as in game-matchday-b5.js: a port is fn(R, ecx, ...stack
// arguments); `E` is its entry esp (R.sp when called); callees are entered
// at the original's esp for the call (`at` / `vat` of game-rules-base.js).
// Compared call by call in src/test/game-matchday-b6.test.js. Branches the
// traced calls do not take are ported from the disassembly (marked
// "untested"); a callee that is not ported throws Unported by itself;
// docs/game-heap.md 54 lists them. Registered through game-load.js's PORTS.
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
  function def(addr, args, ret, fn, extra) {
    P[addr] = fn;
    SPEC[addr] = Object.assign({ args, ret }, extra || {});
  }
  // the secondary base of an object with a virtual base: this + 4 plus the
  // offset at [[this + 4] + 4] (read again at each use, as the original)
  const vbase = (m, p) => u32(p + 4 + (m.u32(u32(m.u32(u32(p + 4)) + 4)) | 0));
  const setLo = (m, a, b) => m.w8(a, b & 0xff);

  const TEB = 0x0efe0000;
  // an SEH record at E-0xc .. E-4 (state -1), linked into fs:[0] when the
  // thread block is mapped; the returned function unlinks it
  function seh(R, E, handler) {
    const m = R.m;
    m.w32(u32(E - 4), 0xffffffff);
    m.w32(u32(E - 8), handler);
    if (!m.segments.some(g => g.base === TEB)) return () => {};
    m.w32(u32(E - 0xc), m.u32(TEB));
    m.w32(TEB, u32(E - 0xc));
    return () => m.w32(TEB, m.u32(u32(E - 0xc)));
  }

  const REGISTRY = 0x009824d0;
  const NEW = 0x009740c0, DELETE = 0x009740b0, FREE = 0x00a3ff52;
  const REALLOC = 0x00401050, HEAP = 0x00eecc70;
  const ADD_DAYS = 0x00995c20;
  const SHORT_DATE = 0x00ab53bc, DATE = 0x00add61c;
  const GAME_DATE = 0x00d54f98;
  const PERSON = 0x0074d2f0, OWNER = 0x0074d2e0, AS_PERSON = 0x00722090;

  // ---------------------------------------------------------------------
  // dates
  // ---------------------------------------------------------------------

  // 00975c20 (thiscall): a date's key: ((u16 +6) << 9 | i16 +4) << 8
  def(0x00975c20, 0, 'u32', (R, t) => {
    const m = R.m;
    return u32(((m.u16(u32(t + 6)) << 9) | i16(m.u16(u32(t + 4)))) << 8);
  });

  // 00995cc0 (thiscall; n): the byte +8 (a period of the year, 0 .. 0x48)
  // moved on by n / 15 (truncated); each 0x49 past the end is one call of
  // 00995c20(local, 1) whose result (+4, +6, +8) is copied back. The
  // local's vftable is written after each copy.
  def(0x00995cc0, 1, null, (R, t, n) => {
    const m = R.m;
    const E = R.sp;
    let b = ((n | 0) / 15 | 0) + i8(m.u8(u32(t + 8)));
    if (b >= 0x49) {
      let k = Math.floor(b / 0x49);
      b -= k * 0x49;
      do {
        const p = u32(at(R, u32(E - 0x24), ADD_DAYS, t, u32(E - 0xc), 1));
        m.w16(u32(t + 6), m.u16(u32(p + 6)));
        m.w16(u32(t + 4), m.u16(u32(p + 4)));
        m.w8(u32(t + 8), m.u8(u32(p + 8)));
        m.w32(u32(E - 0xc), SHORT_DATE);
      } while (--k);
    }
    m.w8(u32(t + 8), b);
  });

  // 00995d40 (thiscall): the byte +8 plus one; at 0x49 it is 0 and the
  // date moves on by 00995c20(local E-0x18, 1) (+4 and +6 copied back).
  // eax: this.
  def(0x00995d40, 0, 'u32', (R, t) => {
    const m = R.m;
    const E = R.sp;
    const done = seh(R, E, 0x00a8ba18);
    const c = (m.u8(u32(t + 8)) + 1) & 0xff;
    m.w8(u32(t + 8), c);
    if (c === 0x49) {
      m.w16(u32(E - 0x1e), 0x76c);
      m.w16(u32(E - 0x20), 0);
      m.w32(u32(E - 0x24), DATE);
      m.w8(u32(E - 0x1c), 0);
      m.w32(u32(E - 4), 0);
      m.w8(u32(t + 8), 0);
      const p = u32(at(R, u32(E - 0x34), ADD_DAYS, t, u32(E - 0x18), 1));
      const y = m.u16(u32(p + 6));
      m.w16(u32(t + 4), m.u16(u32(p + 4)));
      m.w16(u32(t + 6), y);
    }
    done();
    return u32(t);
  });

  // 007725d0 (thiscall; a, date d): this +4 = d's key (00975c20 on a short
  // date local at E-0x14), this +8 = a's +8, or -1 without a. eax: +8.
  def(0x007725d0, 2, 'u32', (R, t, a, d) => {
    const m = R.m;
    const E = R.sp;
    const done = seh(R, E, 0x00a76fc8);
    m.w32(u32(E - 0x14), SHORT_DATE);
    m.w16(u32(E - 0x10), m.u16(u32(d + 4)));
    m.w16(u32(E - 0xe), m.u16(u32(d + 6)));
    m.w32(u32(E - 4), 0);
    m.w32(u32(t + 4), u32(at(R, u32(E - 0x1c), 0x00975c20, u32(E - 0x14))));
    const r = u32(a) !== 0 ? m.u32(u32(a + 8)) : 0xffffffff;
    m.w32(u32(t + 8), r);
    done();
    return r;
  });

  // 007b1d10 (thiscall on a fixture; out): 007725d0 on out with the
  // fixture's +0x10 and its date +0x24
  def(0x007b1d10, 1, 'u32', (R, t, out) =>
    u32(at(R, u32(R.sp - 0xc), 0x007725d0, out, R.m.u32(u32(t + 0x10)), u32(t + 0x24))));

  // ---------------------------------------------------------------------
  // the side's owner and person checks
  // ---------------------------------------------------------------------

  // 00754430 (thiscall): al 1 when this's vf +8 (a type id) is one of
  // 0x1aa4c, 0x1aa4d, 0x23e6f, 0x23e70, 0x894db .. 0x894de or 0x43238d
  // (signed compares); the upper bytes of eax are the id's
  def(0x00754430, 0, 'u8', (R, t) => {
    const id = vat(R, u32(R.sp - 4), t, 8) | 0;
    let ok;
    if (id > 0x894de) ok = id === 0x43238d;
    else if (id >= 0x894db) ok = true;
    else if (id > 0x23e70) ok = false;
    else if (id >= 0x23e6f) ok = true;
    else ok = id >= 0x1aa4c && id <= 0x1aa4d;
    return u32((id & ~0xff) | (ok ? 1 : 0));
  });

  // 0074f5b0 (thiscall on a side; a): the person in charge. For the first
  // side of its owner (+0x1c; list +0x58, count byte +0x60): +0x4c, or
  // with a the first of the list +0x6c (count byte +0x74) whose virtual
  // base's vf +0x9c (+0x88 when the byte +0x24 is set) passes 007225e0
  // (untested). For another side: the first side's 0074f5b0(1), and with
  // a, 00770460 on its 00722090 cast (untested).
  def(0x0074f5b0, 1, 'u32', (R, t, a) => {
    const m = R.m;
    const E = R.sp;
    const S = u32(E - 0xc);
    // (ra: the call's return address stays below; a round copied later on this
    // stack, 008176b0, takes it along)
    const first = ra => {
      const o = m.u32(u32(t + 0x1c));
      if (!(i8(m.u8(u32(o + 0x60))) > 0)) return 0;
      if (ra) m.w32(u32(S - 8), ra);
      return u32(vat(R, u32(S - 8), u32(o + 0x58), 0x24, 0));
    };
    if (u32(t) !== first(0x0074f5ca)) {
      const r = u32(at(R, u32(S - 8), 0x0074f5b0, first(0x0074f677), 1));
      m.w32(u32(E - 8), r);
      if (r === 0) return 0;
      const q = u32(at(R, u32(S - 4), AS_PERSON, vbase(m, r)));
      if (q !== 0 && (a & 0xff) !== 0) at(R, u32(S - 0xc), 0x00770460, q, t, u32(E - 8));   // untested
      return m.u32(u32(E - 8));
    }
    const h = m.u32(u32(t + 0x4c));
    if (h !== 0 || (a & 0xff) === 0) return h;
    // a side without a manager of its own (ebx, edi saved here; the return
    // addresses stay below, as above)
    const S2 = u32(E - 0x14);
    let bl = 0;
    B.saveReg(R, u32(E - 0x10), 'ebx'); B.saveReg(R, u32(E - 0x14), 'edi');
    const ra = (o, a) => m.w32(u32(S2 - o), a), ebx = R.regs && R.regs.ebx;
    const held = f => B.withRegs(R, { ebx: ebx === undefined || ebx === null ? ebx : u32((ebx & ~0xff) | bl), edi: u32(t + 0x6c) }, f);
    setLo(m, u32(E - 4), bl);
    if (i8(m.u8(u32(t + 0x74))) <= 0) return 0;
    for (;;) {
      ra(8, 0x0074f603);
      const p = u32(held(() => vat(R, u32(S2 - 8), u32(t + 0x6c), 0x24, m.u32(u32(E - 4)))));
      m.w32(u32(E - 8), p);
      const other = m.u8(u32(t + 0x24)) !== 0;
      ra(4, other ? 0x0074f628 : 0x0074f620);
      const v = held(() => vat(R, u32(S2 - 4), vbase(m, p), other ? 0x88 : 0x9c));
      setLo(m, u32(E + 4), v);
      ra(8, 0x0074f636);
      if ((held(() => at(R, u32(S2 - 8), 0x007225e0, null, m.u32(u32(E + 4)))) & 0xff) !== 0) return m.u32(u32(E - 8));
      bl = (bl + 1) & 0xff;
      setLo(m, u32(E - 4), bl);
      if (!(i8(bl) < i8(m.u8(u32(t + 0x74))))) return 0;
    }
  });

  // 00753030 (thiscall on an owner): 0 without sides (byte +0x60), else the
  // first side's 0074f5b0(1). The 1 is pushed before the list's vf +0x24(0)
  // and stays as 0074f5b0's argument.
  def(0x00753030, 0, 'u32', (R, t) => {
    const m = R.m;
    const E = R.sp;
    if (m.u8(u32(t + 0x60)) === 0) return 0;
    m.w32(u32(E - 4), 1);
    // the return address stays below: a news record made later on this stack
    // has its byte in a field it never sets, and 0074b440 writes that out
    m.w32(u32(E - 0xc), 0x00753047);
    const x = u32(vat(R, u32(E - 0xc), u32(t + 0x58), 0x24, 0));
    return u32(at(R, u32(E - 8), 0x0074f5b0, x, 1));
  });

  // 0074ecf0 (thiscall on a side; a): al 1 when its owner's (+0x1c)
  // 00753030 person r has the virtual base's vf +0x140 set, and (a, or
  // r's cast fails 00401a60: untested) and (+0x20 is 0, or 00770460 on
  // the cast: untested). The slot E-4 (this pushed) holds r.
  def(0x0074ecf0, 1, 'u8', (R, t, a) => {
    const m = R.m;
    const E = R.sp;
    const S = u32(E - 8);
    m.w32(u32(E - 4), t);
    const c = m.u32(u32(t + 0x1c));
    if (c === 0) return 0;
    const r = u32(at(R, u32(S - 4), 0x00753030, c));
    m.w32(u32(E - 4), r);
    if (r === 0) return 0;
    if ((vat(R, u32(S - 4), vbase(m, r), 0x140) & 0xff) === 0) return 0;
    if ((a & 0xff) === 0) {
      const q = u32(at(R, u32(S - 4), AS_PERSON, vbase(m, r)));
      if ((at(R, u32(S - 4), 0x00401a60, q) & 0xff) !== 0) return 0;          // untested
    }
    if (m.u32(u32(t + 0x20)) !== 0) {
      m.w32(u32(S - 4), u32(E - 4));
      m.w32(u32(S - 8), t);
      const q = u32(at(R, u32(S - 0xc), AS_PERSON, vbase(m, m.u32(u32(E - 4)))));
      if ((at(R, u32(S - 0xc), 0x00770460, q, t, u32(E - 4)) & 0xff) === 0) return 0;   // untested
    }
    return 1;
  });

  // both push esi and hold their object in it for their calls: 0074f5b0's
  // slot of it is read later as the byte +0x1d of 00608840's message
  const holdsEsi = (addr, off) => {
    const f = P[addr];
    P[addr] = (R, t, a) => {
      if (!R.regs) return f(R, t, a);
      B.saveReg(R, u32(R.sp - off), 'esi');
      return B.withRegs(R, { esi: u32(t) }, () => f(R, t, a));
    };
  };
  holdsEsi(0x0074f5b0, 0xc);
  holdsEsi(0x0074ecf0, 8);

  // 006dc570 (s, a, b; ecx unused): al 1 when s's byte +0x24 is 0, s's
  // person (0074d2f0) is absent or has the byte +0xbf set, s's +0x30 is set
  // and its vf +0x1c(1) holds, a is 0 and s's +0x20 is 0; then 1 when s's
  // owner passes 00754430, else b > 0x10 (signed bytes)
  def(0x006dc570, 3, 'u8', (R, _c, s, a, b) => {
    const m = R.m;
    const S = u32(R.sp - 4);
    if (m.u8(u32(s + 0x24)) !== 0) return 0;
    if (u32(at(R, u32(S - 4), PERSON, s)) !== 0) {
      const p = u32(at(R, u32(S - 4), PERSON, s));
      if (m.u8(u32(p + 0xbf)) === 0) return 0;
    }
    const o = m.u32(u32(s + 0x30));
    if (o === 0) return 0;
    if ((vat(R, u32(S - 8), o, 0x1c, 1) & 0xff) === 0) return 0;
    if ((a & 0xff) !== 0) return 0;
    if (m.u32(u32(s + 0x20)) !== 0) return 0;
    if (u32(at(R, u32(S - 4), OWNER, s)) !== 0) {
      const w = u32(at(R, u32(S - 4), OWNER, s));
      if ((at(R, u32(S - 4), 0x00754430, w) & 0xff) !== 0) return 1;
    }
    return i8(b) > 0x10 ? 1 : 0;
  });

  // ---------------------------------------------------------------------
  // the squad picked for a fixture (container: vftable 00c02da0, pointer
  // data +4, count byte +8, capacity byte +0xc)
  // ---------------------------------------------------------------------

  // 006dc750 (k, b, out; ecx unused): the first entry of k whose byte +8
  // has b in its low 5 bits, its index in the byte *out; 0 when none. The
  // index is kept in b's slot's low byte and the slot passed whole.
  def(0x006dc750, 3, 'u32', (R, _c, k, b, out) => {
    const m = R.m;
    const E = R.sp;
    const S = u32(E - 0xc);
    m.w8(out, 0);
    if (i8(m.u8(u32(k + 8))) <= 0) return 0;
    const bl = b & 0xff;
    for (;;) {
      setLo(m, u32(E + 8), m.u8(out));
      const e = u32(vat(R, u32(S - 8), k, 0x24, m.u32(u32(E + 8))));
      if (e !== 0 && (m.u8(u32(e + 8)) & 0x1f) === bl) return e;
      const c = (m.u8(out) + 1) & 0xff;
      m.w8(out, c);
      if (!(i8(c) < i8(m.u8(u32(k + 8))))) return 0;
    }
  });

  // 0068ec20 (thiscall on the container; v, i, unused): slot i (signed
  // byte) = v; past the count the data grows by 0x14 slots at a time
  // (00401050 on the heap 00eecc70) as needed, the new slots zeroed up to
  // the capacity, and the count becomes i + 1
  def(0x0068ec20, 3, null, (R, t, v, i) => {
    const m = R.m;
    const E = R.sp;
    const bl = i & 0xff;
    if (i8(bl) < i8(m.u8(u32(t + 8)))) {
      m.w32(u32(m.u32(u32(t + 4)) + i8(bl) * 4), v);
      return;
    }
    const al = m.u8(u32(t + 0xc));
    if (!(i8(bl) < i8(al))) {                                // untested: no growth on the traced calls
      let dl = al;
      do dl = (dl + 0x14) & 0xff; while (i8(bl) >= i8(dl));
      m.w8(u32(t + 0xc), dl);
      const d = u32(at(R, u32(E - 0x1c), REALLOC, HEAP, m.u32(u32(t + 4)), u32(i8(dl) * 4)));
      const n = i8(m.u8(u32(t + 8)));
      m.w32(u32(t + 4), d);
      for (let q = n; q < i8(dl); q++) m.w32(u32(d + 4 * q), 0);
    }
    m.w32(u32(m.u32(u32(t + 4)) + i8(bl) * 4), v);
    m.w8(u32(t + 8), (bl + 1) & 0xff);
  });

  // the flag by the side's +0x20 (the jump tables at 006dd7c0 / 006dd7d8):
  // 0x20 (006dd51e), 0x40 (006dd542) or none (006dd547)
  const FLAG_SENIOR = [0x20, 0x20, 0x40, 0x40, 0, 0, 0, 0, 0, 0x20];               // +0x20 = 9 .. 18
  const FLAG_OTHER = [0x20, 0, 0, 0, 0, 0, 0, 0, 0x20, 0x20, 0x40, 0x40, 0, 0, 0, 0, 0, 0x20];   // 1 .. 18
  // the entry code by position group (the jump table at 006dd7f8)
  const GROUP_CODE = [4, 9, 0xb, 0xa, 0xd, 0xf, 0xe, 0x10];

  // ---------------------------------------------------------------------
  // 006dd2d0 (thiscall on the match-day manager 00d518f8; side s, fixture
  // f): s's squad for f. A container k (E-0x1c) is filled by block b5's
  // 006dc7b0 (counts by group at E-0x24, n1 in f's argument slot E+8, n2
  // at E-0x3c). Then per group g (0 .. 7, byte E-0x40), while the limits
  // hold (n1 < 0x16 after g 0, n2 <= the cap word E-0x38, code 3: n1 <=
  // 0xf after g 0), entries of k with g's code (006dc750) are taken
  // (k's slot cleared by 0068ec20) until the group's count reaches this's
  // byte +0xa10 + g + code * 8; each gets the code ORed with the flag
  // (E-0x46) and bit 7 from 006dc570 (kept in s's argument slot E+4). The
  // rest of k is marked with bit 7. An entry made new (k without one)
  // calls 0072e9c0 (not ported). Then s's owner's person: vf +0x140 and
  // 006a65b0 / 0041bcb0 (not ported; false on the traced calls).
  // The code (byte E-0x45): s's byte +0x24 set: 1 or 2 by +0xe0 <= 0x16;
  // else 3 when 0074ecf0(0) or the owner's 00754430 holds, else 0.
  // Frame: 0x3c bytes of locals under the SEH record, four registers
  // (S = E-0x58).
  // ---------------------------------------------------------------------
  def(0x006dd2d0, 2, 'u32', (R, t, s, f) => {
    const m = R.m;
    const E = R.sp;
    const S = u32(E - 0x58);
    const done = seh(R, E, 0x00a6dfc8);
    const K = u32(E - 0x1c);
    m.w32(u32(E - 0x34), t);
    m.w8(u32(E - 0x45), 0);
    m.w8(u32(E - 0x46), 0);
    m.w32(u32(E - 0x18), 0);
    m.w8(u32(E - 0x14), 0);
    m.w32(K, 0x00c02da0);
    m.w8(u32(E - 0x10), 0);
    m.w32(u32(E - 4), 0);
    if (u32(f) !== 0) {
      const today = m.u8(0x00d54fa0) === m.u8(u32(f + 0x2c)) && m.u16(0x00d54f9c) === m.u16(u32(f + 0x28)) &&
        m.u16(0x00d54f9e) === m.u16(u32(f + 0x2a));
      m.w8(u32(E + 4), today ? 1 : 0);
    } else {                                                                          // untested
      const mg = u32(at(R, u32(S - 4), 0x00428120, t));
      const r = u32(at(R, u32(S - 0x1c), 0x007d71c0, mg, GAME_DATE, GAME_DATE, s, 0, 0, 1));
      m.w8(u32(E + 4), r !== 0 ? 1 : 0);
    }
    m.w32(u32(E - 0x38), 0x3e8);
    if (m.u32(u32(s + 0x30)) !== 0) vat(R, u32(S - 8), m.u32(u32(s + 0x30)), 0x1c, 1);
    if (u32(at(R, u32(S - 4), OWNER, s)) !== 0) {
      const o = u32(at(R, u32(S - 4), OWNER, s));
      vat(R, u32(S - 4), o, 0x1c);
    }
    at(R, u32(S - 0x1c), 0x006dc7b0, t, s, u32(E - 0x24), u32(E + 8), u32(E - 0x3c), K, f);

    // which way: 'mark' (006dd450: every entry of k marked), 'main' (006dd48d)
    let way = 'main';
    if (m.u8(u32(s + 0x24)) === 1) {
      const al = m.u8(u32(s + 0xe1));
      m.w16(u32(E - 0x38), i8(m.u8(u32(s + 0xe0))) & 0xffff);
      if (al === 0) way = 'mark';
      else {
        let mark = false;
        if (i8(m.u8(u32(E + 8))) >= 0xb) {
          const lim = i8(al) > 0x10 ? 0x10 : i8(al);
          if (i8(m.u8(u32(E - 0x3c))) > lim) mark = true;
        }
        if (!mark) {                                                                  // untested from here
          if ((at(R, u32(S - 4), 0x0078c690, s) & 0xff) === 0) {
            let bl = 0;
            const o = m.u32(u32(s + 0x1c));
            if (o !== 0 && i8(m.u8(u32(o + 0x60))) > 0 && u32(vat(R, u32(S - 8), u32(o + 0x58), 0x24, 0)) !== 0) {
              const x = u32(at(R, u32(S - 0xc), 0x004027d0, m.u32(u32(s + 0x1c)), 0, 0));
              if ((at(R, u32(S - 8), 0x0074ecf0, x, 0) & 0xff) !== 0) bl = 1;
            }
            if (i8(m.u8(u32(s + 0xe4))) > 0x1e || bl !== 0) mark = true;
          }
        }
        if (mark) way = 'mark';
      }
    }
    const markRest = () => {
      let bl = 0;
      setLo(m, u32(E - 0x40), bl);
      if (i8(m.u8(u32(E - 0x14))) <= 0) return;
      do {
        const e = u32(vat(R, u32(S - 8), K, 0x24, m.u32(u32(E - 0x40))));
        if (e !== 0) m.w8(u32(e + 8), m.u8(u32(e + 8)) | 0x80);
        bl = (bl + 1) & 0xff;
        setLo(m, u32(E - 0x40), bl);
      } while (i8(bl) < i8(m.u8(u32(E - 0x14))));
    };
    if (way === 'mark') markRest();
    else {
      setLo(m, u32(E + 4), at(R, u32(S - 0x10), 0x006dc570, t, s, m.u32(u32(E + 4)), m.u32(u32(E - 0x3c))));
      let flag = 0;
      if (m.u8(u32(s + 0x24)) === 1) {
        m.w8(u32(E - 0x45), (i8(m.u8(u32(s + 0xe0))) <= 0x16 ? 1 : 0) + 1);
        const k = u32(m.u32(u32(s + 0x20)) - 9);
        flag = k <= 9 ? FLAG_SENIOR[k] : 0;
      } else {
        if ((at(R, u32(S - 8), 0x0074ecf0, s, 0) & 0xff) !== 0) m.w8(u32(E - 0x45), 3);
        else if (u32(at(R, u32(S - 4), OWNER, s)) !== 0) {
          const o = u32(at(R, u32(S - 4), OWNER, s));
          if ((at(R, u32(S - 4), 0x00754430, o) & 0xff) !== 0) m.w8(u32(E - 0x45), 3);
        }
        const c30 = m.u32(u32(s + 0x30));
        if (c30 !== 0 && (vat(R, u32(S - 8), c30, 0x1c, 1) & 0xff) !== 0 && m.u32(u32(s + 0x20)) === 0) flag = 0x20;
        else {
          const k = u32(m.u32(u32(s + 0x20)) - 1);
          flag = k <= 0x11 ? FLAG_OTHER[k] : 0;
        }
      }
      if (flag !== 0) m.w8(u32(E - 0x46), flag);
      m.w8(u32(E - 0x40), 0);
      let last = u32(f);                                      // esi: the last entry, its low word the count
      for (;;) {
        const g = i8(m.u8(u32(E - 0x40)));
        const dl = i8(m.u8(u32(E + 8)));
        const cl = i8(m.u8(u32(E - 0x45)));
        if (g !== 0 && dl >= 0x16) break;
        last = u32((last & 0xffff0000) | (i8(m.u8(u32(E - 0x3c))) & 0xffff));
        if (i8(m.u8(u32(E - 0x3c))) > i16(m.u16(u32(E - 0x38)))) break;
        if (cl === 3 && g !== 0 && dl > 0xf) break;
        const lim = u32(t + 0xa10 + g + cl * 8);
        m.w32(u32(E - 0x30), u32(g));
        m.w32(u32(E - 0x28), lim);
        if (i8(m.u8(u32(E - 0x24 + g))) < i8(m.u8(lim))) {
          for (;;) {
            const gg = m.u32(u32(E - 0x30));
            let bl = gg <= 7 ? GROUP_CODE[gg] : 0x10;
            setLo(m, u32(E - 0x44), bl);
            const e = u32(at(R, u32(S - 0x10), 0x006dc750, t, K, m.u32(u32(E - 0x44)), u32(E - 0x2c)));
            if (e === 0) {                                                            // untested
              const n = u32(at(R, u32(S - 8), 0x0071d440, null, 0x30));
              const x = n !== 0 ? u32(at(R, u32(S - 8), 0x00401680, n, 1)) : 0;
              const ctr = m.u32(0x00d54f70);
              m.w32(0x00d54f70, u32(ctr + 1));
              m.w32(u32(x + 8 + m.u32(u32(m.u32(u32(x + 4)) + 4))), ctr);
              at(R, u32(S - 8), 0x0072e9c0, 0x00d54ec8, x);
              bl |= m.u8(u32(E - 0x46));
              m.w32(u32(x + 0xc), s);
              m.w8(u32(x + 8), bl);
              const vb = u32(x + 4 + m.u32(u32(m.u32(u32(x + 4)) + 4)));
              last = vb;
              vat(R, u32(S - 0x1c), m.u32(u32(s + 0x1c)), 0x2c, vb, 1, s, 0, 0xffffffff, 0);
              e2(x);
            } else {
              last = e;
              at(R, u32(S - 0x10), 0x0068ec20, K, 0, m.u32(u32(E - 0x2c)), 1);
              bl |= m.u8(u32(E - 0x46));
              m.w8(u32(e + 8), bl);
              e2(e);
            }
            const n1 = (m.u8(u32(E + 8)) + 1) & 0xff;
            const n2 = (m.u8(u32(E - 0x3c)) + 1) & 0xff;
            m.w8(u32(E + 8), n1);
            m.w8(u32(E - 0x3c), n2);
            if (i8(n2) > i16(m.u16(u32(E - 0x38)))) break;
            const g2 = m.u32(u32(E - 0x30));
            const c = (m.u8(u32(E - 0x24 + g2)) + 1) & 0xff;
            const top = m.u8(m.u32(u32(E - 0x28)));
            m.w8(u32(E - 0x24 + g2), c);
            if (!(i8(c) < i8(top))) break;
          }
        }
        const nx = (m.u8(u32(E - 0x40)) + 1) & 0xff;
        m.w8(u32(E - 0x40), nx);
        if (!(i8(nx) < 8)) break;
      }
      markRest();
      const r = u32(at(R, u32(S - 4), 0x00753030, m.u32(u32(s + 0x1c))));
      m.w32(u32(S - 0x18), last);                                                 // saved by 0074f5b0 (esi: the last entry)
      if (r !== 0 && (vat(R, u32(S - 4), vbase(m, r), 0x140) & 0xff) !== 0) {     // untested
        const q = u32(at(R, u32(S - 4), AS_PERSON, vbase(m, r)));
        const x = u32(at(R, u32(S - 4), 0x006a65b0, q));
        if (x !== 0) at(R, u32(S - 4), 0x0041bcb0, x);
      }
    }
    // bit 7 of the entry's byte +8 from 006dc570's result (s's slot)
    function e2(e) {
      const v = m.u8(u32(e + 8));
      m.w8(u32(e + 8), m.u8(u32(E + 4)) !== 0 ? v | 0x80 : v & 0x7f);
    }
    // k's destructor
    const d = m.u32(u32(E - 0x18));
    m.w32(K, 0x00c02da0);
    if (d !== 0) {
      at(R, u32(S - 8), FREE, null, d);
      m.w32(u32(E - 0x18), 0);
    }
    m.w8(u32(E - 0x14), 0);
    m.w8(u32(E - 0x10), 0);
    m.w32(K, 0x00c02c60);
    done();
    return 0;
  });

  // ---------------------------------------------------------------------
  // the managers' notes
  // ---------------------------------------------------------------------

  // 00435a80: the registry entry of byte 00d0d309 (eax)
  def(0x00435a80, 0, 'u32', (R) => u32(at(R, u32(R.sp - 8), REGISTRY, null, R.m.u8(0x00d0d309))));

  // 006d0480 (thiscall on a u16-counted pointer array; v, i): v inserted at
  // index i (the data grows by 0x14 slots when full, 00401050 on the heap
  // 00eecc70); eax: i
  def(0x006d0480, 2, 'u32', (R, t, v, i) => {
    const m = R.m;
    const E = R.sp;
    const cap = m.u16(u32(t + 0xc));
    if (m.u16(u32(t + 8)) === cap) {
      const n = (cap + 0x14) & 0xffff;
      m.w16(u32(t + 0xc), n);
      m.w32(u32(t + 4), u32(at(R, u32(E - 0x10), REALLOC, HEAP, m.u32(u32(t + 4)), u32(i16(n) * 4))));
    }
    const dx = m.u16(u32(t + 8));
    if (i16(dx) > i16(i)) {                                                           // untested
      let ecx = i16(dx) * 4;
      let k = (dx - i) & 0xffff;
      do {
        const d = m.u32(u32(t + 4));
        m.w32(u32(d + ecx), m.u32(u32(d + ecx - 4)));
        ecx -= 4;
      } while (--k);
    }
    m.w16(u32(t + 8), (m.u16(u32(t + 8)) + 1) & 0xffff);
    m.w32(u32(m.u32(u32(t + 4)) + i16(i) * 4), v);
    return u32(i);
  });

  // 00617c30 (thiscall on the match day; competition c, manager p, code):
  // a 12-byte note (new): the person of p's virtual base (+8), c, 0, code;
  // put into the sorted list +0x4c by the compare function 00616a40 (a
  // copy already there: the note is deleted; untested), at 007db300's
  // index through the list's vf +8
  def(0x00617c30, 3, null, (R, t, c, p, code) => {
    const m = R.m;
    const E = R.sp;
    const S = u32(E - 8);
    m.w32(u32(E - 4), t);
    const r = u32(at(R, u32(S - 8), NEW, null, 0xc));
    if (r !== 0) {
      m.w32(r, m.u32(u32(p + 0xc + m.u32(u32(m.u32(u32(p + 4)) + 4)))));
      m.w32(u32(r + 4), c);
      m.w8(u32(r + 8), 0);
      m.w8(u32(r + 9), code & 0xff);
    }
    m.w32(u32(E - 4), r);
    if (r === 0) return 0;
    const L = u32(t + 0x4c);
    const d = m.u32(u32(t + 0x50));
    if (d !== 0) {
      const h = u32(at(R, u32(S - 0x18), 0x00a400a6, null, u32(E - 4), d, u32(i16(m.u16(u32(L + 8)))), 4, 0x00616a40));
      if (h !== 0) return at(R, u32(S - 8), DELETE, null, m.u32(u32(E - 4)));        // untested
    }
    const k = at(R, u32(S - 0x10), 0x007db300, L, r, 0x00616a40);
    return vat(R, u32(S - 0x14), L, 8, r, k);
  });

  // 0074fa80 (thiscall; key): the +4 of the first entry of the list +0xc0
  // (count byte +0xc8, vf +0x1c) whose [0] is key; 0 when none. The index
  // is the low byte of the slot E-4, which holds this (pushed).
  // Saves ebx, ebp, esi, edi at E-8 .. E-0x14.
  def(0x0074fa80, 1, 'u32', (R, t, key) => {
    const m = R.m;
    const E = R.sp;
    const S = u32(E - 0x14), L = u32(t + 0xc0);
    m.w32(u32(E - 4), t);
    ['ebx', 'ebp', 'esi', 'edi'].forEach((n, k) => B.saveReg(R, u32(E - 8 - 4 * k), n));
    setLo(m, u32(E - 4), 0);
    if (i8(m.u8(u32(t + 0xc8))) <= 0) return 0;
    const ask = i => u32(B.withRegs(R, Object.assign({}, R.regs, { ebx: u32(key), ebp: u32(t), esi: L, edi: i }), () => vat(R, u32(S - 8), L, 0x1c, i)));
    for (;;) {
      const i = m.u32(u32(E - 4));
      if (m.u32(ask(i)) === u32(key)) return m.u32(u32(ask(i) + 4));
      const al = (m.u8(u32(E - 4)) + 1) & 0xff;
      setLo(m, u32(E - 4), al);
      if (!(i8(al) < i8(m.u8(u32(t + 0xc8))))) return 0;
    }
  });

  // 007c3e50 (thiscall; a, flag): a's 0074fa80 entry for this's +4; else
  // with flag a free slot of the list +0x18 (count i16 +0x20; the first
  // entry whose [0] is 0) is given a (0074ec60, 007c1fb0), or 007c3b50
  // adds one (both untested); 0 without flag
  // Saves ebx, ebp, esi at E-4 .. E-0xc, edi at E-0x10 (a later round
  // copies bytes of the first).
  def(0x007c3e50, 2, 'u32', (R, t, a, flag) => {
    const m = R.m;
    const E = R.sp;
    const S = u32(E - 0xc), L = u32(t + 0x18);
    ['ebx', 'ebp', 'esi'].forEach((n, k) => B.saveReg(R, u32(E - 4 - 4 * k), n));
    const g = Object.assign({}, R.regs, { ebx: u32(a), ebp: 0, esi: u32(t) });
    const under = (x, f) => u32(B.withRegs(R, Object.assign({}, g, x), f));
    const r = under({}, () => at(R, u32(S - 8), 0x0074fa80, a, m.u32(u32(t + 4))));
    if (r !== 0) return r;
    let e = 0;                                                                        // untested from here
    B.saveReg(R, u32(E - 0x10), 'edi');
    for (let di = 0; i16(di) < i16(m.u16(u32(t + 0x20))); di++) {
      const x = under({ ebx: L, edi: di }, () => vat(R, u32(E - 0x18), L, 0x24, u32(di)));
      if (m.u32(x) === 0) { e = x; break; }
    }
    if ((flag & 0xff) === 0) return 0;
    if (e !== 0) {
      m.w32(e, a);
      under({ ebp: e }, () => at(R, u32(S - 0xc), 0x0074ec60, a, m.u32(u32(t + 4)), e));
      under({ ebp: e }, () => at(R, u32(S - 8), 0x007c1fb0, t, e));
      return e;
    }
    return under({}, () => at(R, u32(S - 8), 0x007c3b50, t, a));
  });

  // 00618c30 (thiscall on the match day; competition c, manager p): al 1
  // when p is to be noted for c:
  //   - p's club (the virtual base's vf +0x90) has c at +0x30;
  //   - else c's vf +0x70 fills a pointer holder (E-0x18, vftable 00bf4770);
  //     with entries, one must match p's club's person's +0x88 (the
  //     functor 00bf4880 at E-0x20 on E-0x24), else al 0;
  //   - then c's vf +0x114 object's 007c3e50 for p's club (vf +0x90) or
  //     his vf +0x84: the holder is destroyed (00618640), al 1;
  //   - else (untested) p's vf +0xbc entries (count vf +0xc0, index in
  //     p's slot E+8), then c's byte +0x8d 5, vf +8 0x2381d, or i16 +0x60
  //     above 0xf with +0x4c 0.
  // The holder's data is freed on the other ways out.
  def(0x00618c30, 2, 'u8', (R, t, c, p) => {
    const m = R.m;
    const E = R.sp;
    const S = u32(E - 0x34);
    const done = seh(R, E, 0x00a67c38);
    m.w32(u32(E - 0x18), 0x00bf4770);
    m.w32(u32(E - 0x14), 0);
    m.w8(u32(E - 0x10), 0);
    m.w32(u32(E - 4), 0);
    const vb = () => vbase(m, p);
    const fin = v => {
      const d = m.u32(u32(E - 0x14));
      m.w32(u32(E - 0x18), 0x00bf4770);
      if (d !== 0) at(R, u32(S - 8), FREE, null, d);
      done();
      return v;
    };
    if (u32(vat(R, u32(S - 4), vb(), 0x90)) !== 0 &&
      m.u32(u32(u32(vat(R, u32(S - 4), vb(), 0x90)) + 0x30)) === u32(c)) return fin(1);
    vat(R, u32(S - 8), c, 0x70, u32(E - 0x18));
    let y = 0;
    if (u32(vat(R, u32(S - 4), vb(), 0x90)) !== 0) {
      const club = u32(vat(R, u32(S - 4), vb(), 0x90));
      y = m.u32(u32(u32(at(R, u32(S - 4), PERSON, club)) + 0x88));
    }
    m.w32(u32(E - 0x24), y);
    const n = m.u8(u32(E - 0x10));
    if (n !== 0) {
      m.w32(u32(E - 0x1c), u32(E - 0x24));
      m.w32(u32(E - 0x20), 0x00bf4880);
      if (m.u32(u32(E - 0x14)) === 0) return fin(0);
      const top = i8(n) - 1;
      let hit = false;
      for (let k = 0; k <= top; k++) {
        const fn = m.u32(m.u32(u32(E - 0x20)));
        if ((at(R, u32(S - 8), fn, u32(E - 0x20), u32(m.u32(u32(E - 0x14)) + k * 4)) & 0xff) !== 0) { hit = true; break; }
      }
      if (!hit) return fin(0);
    }
    const tryBy = slot => {
      if (u32(vat(R, u32(S - 4), vb(), slot)) === 0) return false;
      if (u32(vat(R, u32(S - 4), c, 0x114)) === 0) return false;
      m.w32(u32(S - 4), 0);
      const a = u32(vat(R, u32(S - 8), vb(), slot));
      m.w32(u32(S - 8), a);
      const o = u32(vat(R, u32(S - 0xc), c, 0x114));
      return u32(at(R, u32(S - 0xc), 0x007c3e50, o, a, 0)) !== 0;
    };
    if (tryBy(0x90) || tryBy(0x84)) {
      at(R, u32(S - 4), 0x00618640, u32(E - 0x18));
      done();
      return 1;
    }
    // untested from here
    let bl = 0;
    setLo(m, u32(E + 8), bl);
    if (i8(vat(R, u32(S - 4), vb(), 0xc0)) > 0) {
      do {
        if (u32(vat(R, u32(S - 4), c, 0x114)) !== 0) {
          m.w32(u32(S - 4), 0);
          const a = u32(vat(R, u32(S - 0x10), vb(), 0xbc, m.u32(u32(E + 8)), 0));
          m.w32(u32(S - 8), a);
          const o = u32(vat(R, u32(S - 0xc), c, 0x114));
          if (u32(at(R, u32(S - 0xc), 0x007c3e50, o, a, 0)) !== 0) return fin(1);
        }
        bl = (bl + 1) & 0xff;
        setLo(m, u32(E + 8), bl);
      } while (i8(bl) < i8(vat(R, u32(S - 4), vb(), 0xc0)));
    }
    if (m.u8(u32(c + 0x8d)) === 5) return fin(1);
    if (u32(vat(R, u32(S - 4), c, 8)) === 0x2381d) return fin(1);
    if (i16(m.u16(u32(c + 0x60))) > 0xf && m.u32(u32(c + 0x4c)) === 0) return fin(1);
    return fin(0);
  });

  // 006077e0 (thiscall on a manager p; fixture f): al 1 when one of p's
  // list +0x80 (count byte +0x88) matches f's key (00435a80-style registry
  // byte 00d0d311; f's 007b1d10 into the local E-0x18, vftable 00adb880)
  // by 0042a7c0 and neither side passes 00616890; a match that a side
  // passes is dropped from the list (vf +0x10). All untested past the
  // count: p's list is empty on the traced calls. The index is kept in f's
  // argument slot's low byte.
  def(0x006077e0, 1, 'u8', (R, p, f) => {
    const m = R.m;
    const E = R.sp;
    const S = u32(E - 0x2c);
    const done = seh(R, E, 0x00a66f48);
    m.w32(u32(E - 0x18), 0x00adb880);
    m.w32(u32(E - 0x14), 0xffffffff);
    m.w32(u32(E - 0x10), 0xffffffff);
    m.w32(u32(E - 4), 0);
    const G = u32(at(R, u32(S - 8), REGISTRY, null, m.u8(0x00d0d311)));
    m.w32(u32(E - 0x1c), G);
    at(R, u32(S - 8), 0x007b1d10, f, u32(E - 0x18));
    let bl = 0;
    setLo(m, u32(E + 4), bl);
    const ret = v => { done(); return v; };
    if (i8(m.u8(u32(p + 0x88))) <= 0) return ret(0);
    const L = u32(p + 0x80);
    for (;;) {                                                                        // untested
      m.w32(u32(S - 4), u32(E - 0x18));
      const it = u32(vat(R, u32(S - 0xc), L, 0x24, m.u32(u32(E + 4))));
      if ((at(R, u32(S - 8), 0x0042a7c0, it, u32(E - 0x18)) & 0xff) !== 0) break;
      bl = (bl + 1) & 0xff;
      setLo(m, u32(E + 4), bl);
      if (!(i8(bl) < i8(m.u8(u32(p + 0x88))))) return ret(0);
    }
    const g = m.u32(u32(E - 0x1c));
    if ((at(R, u32(S - 0x10), 0x00616890, g, p, m.u32(u32(f + 0x10)), f) & 0xff) === 0 &&
      (at(R, u32(S - 0x10), 0x00616890, g, p, m.u32(u32(f + 0x18)), f) & 0xff) === 0) return ret(1);
    vat(R, u32(S - 0x10), L, 0x10, m.u32(u32(E + 4)), 1, 1);
    return ret(0);
  });

  // ---------------------------------------------------------------------
  // 0061c430 (thiscall on the match day; dates from, to, list into): the
  // fixtures from `from` to `to` (007d9b40 on the fixture manager), put
  // into `into` (the found list itself when 0; written back to the
  // argument slot; returned). For each fixture f (index E-0x3c):
  //   - added to into (vf +4) when into is another list;
  //   - this's date +0x10 raised to f's date (+0x28 / +0x2a / +0x2c);
  //   - 00435a80; 006dd2d0 for both sides (+0x10, +0x18) on the static
  //     match-day manager 00d518f8;
  //   - for each manager p of the static list 00d518f4 (index E-0x34; not
  //     p's byte +0xa2, not i16 +0xa0 = -2), for both sides (k E-0x4e, the
  //     side's slot E-0x40, side E-0x44): code 1 when the side's 0074f5b0(1)
  //     is p (unless f's competition's vf +0x58 and p's 007703c0 entry says
  //     otherwise: untested), 2 when 006077e0 holds, 3 when the side's
  //     0074ecf0(0) holds; a code is noted by 00617c30 (code in the low
  //     byte of E-0x48, passed whole), codes 1 and 2 also by 0061bff0 (not
  //     ported); the flag byte E-0x4d is set;
  //   - f's competition c, when the list +0x38 has no entry for it (the
  //     functor at E-0x2c, vftable 00bf4878, on E-0x30): added, and each
  //     manager for whom 00618c30 holds noted with code 4.
  // Then the found list is destroyed unless it is into. With the flag set
  // and both dates' periods (byte +8) giving a non-zero code: the date
  // +0x18 = +0x10 moved on by 0x69 (00995cc0), copied to E-0x24; `to`
  // copied to E-0x18 and moved on by one period (00995d40); E-0x24's
  // period is 0 when its day is after from's; when E-0x24 is not before
  // E-0x18, 0061c430(E-0x18, E-0x24, into) recurses.
  // Frame: 0x44 bytes of locals under the SEH record, four registers
  // (S = E-0x60).
  // ---------------------------------------------------------------------
  const periodCode = b => {
    const c = i8(b) - 1;
    return ((((c / 4) | 0) + 6) * 100 + (c % 4) * 15) & 0xffff;
  };
  def(0x0061c430, 3, 'u32', (R, t, from, to, into) => {
    const m = R.m;
    const E = R.sp;
    const S = u32(E - 0x60);
    const done = seh(R, E, 0x00a681ec);
    // into is a JS value (docs/game-heap.md 40); the original also writes
    // its slot when it takes the found list
    let intoV = u32(into);
    const INTO = () => intoV;
    m.w32(u32(E - 0x4c), t);
    const mgr = u32(at(R, u32(S - 4), 0x00428120, t));
    if ((m.u8(0x00d518fc) & 1) === 0) {
      m.w32(0x00d518fc, m.u32(0x00d518fc) | 1);
      m.w32(u32(E - 4), 0);
      m.w32(0x00d518f8, u32(at(R, u32(S - 8), REGISTRY, null, m.u8(0x00d0d31b))));
      m.w32(u32(E - 4), 0xffffffff);
    }
    if ((m.u8(0x00d518fc) & 2) === 0) {
      m.w32(0x00d518fc, m.u32(0x00d518fc) | 2);
      m.w32(u32(E - 4), 1);
      m.w32(0x00d518f4, u32(at(R, u32(S - 8), REGISTRY, null, m.u8(0x00d0d30d))));
      m.w32(u32(E - 4), 0xffffffff);
    }
    m.w8(u32(E - 0x4d), 0);
    const fx = u32(B.withRegs(R, { ebx: t, ebp: to, esi: mgr }, () => at(R, u32(S - 0x24), 0x007d9b40, mgr, from, to, 1, 0, 0, 1, 0xffffffff, 0xffffffff)));
    if (intoV === 0) { intoV = fx; m.w32(u32(E + 0xc), fx); }
    m.w32(u32(E - 0x38), fx);
    if (fx === 0) { done(); return INTO(); }
    m.w32(u32(E - 0x3c), 0);
    if (i16(m.u16(u32(fx + 8))) > 0) {
      do {
        const f = u32(vat(R, u32(S - 8), fx, 0x24, m.u32(u32(E - 0x3c))));
        if (fx !== INTO()) vat(R, u32(S - 8), INTO(), 4, f);
        // this's date +0x10 raised to f's
        const ty = m.u16(u32(t + 0x12)), fy = m.u16(u32(f + 0x2a));
        let later = ty < fy;
        if (ty === fy) {
          const td = i16(m.u16(u32(t + 0x10))), fd = i16(m.u16(u32(f + 0x28)));
          later = td < fd || (td === fd && i8(m.u8(u32(t + 0x14))) < i8(m.u8(u32(f + 0x2c))));
        }
        if (later) {
          m.w16(u32(t + 0x12), m.u16(u32(f + 0x2a)));
          m.w16(u32(t + 0x10), m.u16(u32(f + 0x28)));
          m.w8(u32(t + 0x14), m.u8(u32(f + 0x2c)));
        }
        at(R, u32(S - 4), 0x00435a80, null);
        at(R, u32(S - 0xc), 0x006dd2d0, m.u32(0x00d518f8), m.u32(u32(f + 0x10)), f);
        at(R, u32(S - 0xc), 0x006dd2d0, m.u32(0x00d518f8), m.u32(u32(f + 0x18)), f);
        // the managers, both sides each
        m.w32(u32(E - 0x34), 0);
        while (i16(m.u32(u32(E - 0x34))) < i16(m.u16(u32(m.u32(0x00d518f4) + 0x10)))) {
          const ml = m.u32(0x00d518f4);
          const p = u32(vat(R, u32(S - 8), u32(ml + 8), 0x24, m.u32(u32(E - 0x34))));
          if (m.u8(u32(p + 0xa2)) === 0 && m.u16(u32(p + 0xa0)) !== 0xfffe) {
            m.w8(u32(E - 0x4e), 0);
            m.w32(u32(E - 0x40), u32(f + 0x10));
            do {
              let side, code = 0, check3 = true;
              if (i8(m.u8(u32(E - 0x4e))) > 1) {                                      // untested
                m.w32(u32(E - 0x44), 0);
                side = 0;
              } else {
                side = m.u32(m.u32(u32(E - 0x40)));
                m.w32(u32(E - 0x44), side);
              }
              if (side !== 0 && i8(m.u8(u32(E - 0x4e))) <= 1 &&
                u32(at(R, u32(S - 8), 0x0074f5b0, side, 1)) === p) {
                code = 1;
                const comp = m.u32(u32(f + 4));
                if (comp !== 0 && (vat(R, u32(S - 4), comp, 0x58) & 0xff) !== 0) {       // untested
                  const r = u32(at(R, u32(S - 8), 0x007703c0, u32(p + 0xd8), side));
                  if (r !== 0 && m.u8(u32(r + 1)) !== 0) code = 0;
                }
              } else if (side === 0 || i8(m.u8(u32(E - 0x4e))) > 1) {
                if ((at(R, u32(S - 8), 0x006077e0, p, f) & 0xff) !== 0) code = 2;     // untested
                else if (side === 0) check3 = false;
              }
              if (code === 0 && check3 && (at(R, u32(S - 8), 0x0074ecf0, side, 0) & 0xff) !== 0) code = 3;
              if (code !== 0) {
                setLo(m, u32(E - 0x48), code);
                const w = m.u32(u32(E - 0x48));
                at(R, u32(S - 0x10), 0x00617c30, t, m.u32(u32(f + 4)), p, w);
                m.w8(u32(E - 0x4d), 1);
                if (code !== 3) at(R, u32(S - 0x14), 0x0061bff0, t, f, p, m.u32(u32(E - 0x44)), w);   // untested
              }
              m.w8(u32(E - 0x4e), (m.u8(u32(E - 0x4e)) + 1) & 0xff);
              m.w32(u32(E - 0x40), u32(m.u32(u32(E - 0x40)) + 8));
            } while (i8(m.u8(u32(E - 0x4e))) <= 2);
          }
          m.w32(u32(E - 0x34), u32(m.u32(u32(E - 0x34)) + 1));
        }
        // f's competition, once per call
        const list = u32(t + 0x38);
        m.w32(u32(E - 0x30), m.u32(u32(f + 4)));
        m.w32(u32(E - 0x2c), 0x00bf4878);
        m.w32(u32(E - 0x28), u32(E - 0x30));
        let seen = false;
        if (m.u32(u32(t + 0x3c)) !== 0) {
          const top = i16(m.u16(u32(list + 8))) - 1;
          for (let k = 0; k <= top; k++) {
            const fn = m.u32(m.u32(u32(E - 0x2c)));
            if ((at(R, u32(S - 8), fn, u32(E - 0x2c), u32(m.u32(u32(list + 4)) + k * 4)) & 0xff) !== 0) {
              seen = true;   // k is never -1 here
              break;
            }
          }
        }
        if (!seen) {
          vat(R, u32(S - 8), list, 4, m.u32(u32(E - 0x30)));
          for (let j = 0; i16(j) < i16(m.u16(u32(m.u32(0x00d518f4) + 0x10))); j++) {
            const ml = m.u32(0x00d518f4);
            const p = u32(vat(R, u32(S - 8), u32(ml + 8), 0x24, u32(j)));
            if ((at(R, u32(S - 0xc), 0x00618c30, t, m.u32(u32(f + 4)), p) & 0xff) !== 0) {
              at(R, u32(S - 0x10), 0x00617c30, t, m.u32(u32(f + 4)), p, 4);
              m.w8(u32(E - 0x4d), 1);
            }
          }
        }
        m.w32(u32(E - 0x3c), u32(m.u32(u32(E - 0x3c)) + 1));
      } while (i16(m.u32(u32(E - 0x3c))) < i16(m.u16(u32(m.u32(u32(E - 0x38)) + 8))));
    }
    if (INTO() !== fx) {
      vat(R, u32(S - 0xc), fx, 0x18, 0, 1);
      vat(R, u32(S - 8), fx, 0, 1);
    }
    if (m.u8(u32(E - 0x4d)) === 0) { done(); return INTO(); }
    const fb = m.u8(u32(from + 8));
    if (fb === 0 || periodCode(fb) === 0) { done(); return INTO(); }
    const d = u32(t + 0x18);
    m.w16(u32(d + 6), m.u16(u32(t + 0x12)));
    m.w16(u32(d + 4), m.u16(u32(t + 0x10)));
    m.w8(u32(d + 8), m.u8(u32(t + 0x14)));
    at(R, u32(S - 8), 0x00995cc0, d, 0x69);
    m.w16(u32(E - 0x14), m.u16(u32(to + 4)));
    m.w16(u32(E - 0x12), m.u16(u32(to + 6)));
    m.w32(u32(E - 0x18), DATE);
    m.w8(u32(E - 0x10), m.u8(u32(to + 8)));
    m.w16(u32(E - 0x20), m.u16(u32(d + 4)));
    m.w16(u32(E - 0x1e), m.u16(u32(d + 6)));
    m.w32(u32(E - 4), 2);
    m.w32(u32(E - 0x24), DATE);
    m.w8(u32(E - 0x1c), m.u8(u32(d + 8)));
    m.w8(u32(E - 4), 3);
    at(R, u32(S - 4), 0x00995d40, u32(E - 0x18));
    const si = i16(m.u16(u32(E - 0x20)));
    if (si > i16(m.u16(u32(from + 4)))) m.w8(u32(E - 0x1c), 0);
    const tb = m.u8(u32(to + 8));
    if (tb === 0 || periodCode(tb) === 0) { done(); return INTO(); }
    // E-0x24 not before E-0x18: the next part
    const ay = m.u16(u32(E - 0x1e)), by = m.u16(u32(E - 0x12));
    let before = ay < by;
    if (ay === by) {
      const bd = i16(m.u16(u32(E - 0x14)));
      before = si < bd || (si === bd && i8(m.u8(u32(E - 0x1c))) < i8(m.u8(u32(E - 0x10))));
    }
    if (!before) at(R, u32(S - 0x10), 0x0061c430, t, u32(E - 0x18), u32(E - 0x24), INTO());
    done();
    return INTO();
  });

  const api = { PORTS: P, SPEC };
  if (node && module.exports) module.exports = api;
  else root.CMGameMatchdayB6 = api;
})(this);
