// W2-MD2: a fixture played (play_fixture 0061a7e0, docs/game-day.md, W2-MD2) and
// the fixture functions under it, ported from cm0304.exe 4.1.5 by its
// disassembly: whether the fixture can be played today (00616ca0), whether
// it is played at all (006172a0, 00616bd0), the club updates before it
// (00616980), the teams' last tactics after it (006a7f40), the post-match
// step (0061a120) and the copy of the match's stats record (008c4450 and
// the record copies under it).
//
// The match engine calls of 0061a7e0 (the MATCH constructor 008e9170,
// MATCH set-up 008e97c0, MATCH::start 008e01d0, the quick result 008ddcf0,
// MATCH::simulate 008e3100, MATCH::after_match 008ddb30 under 0061a120 and
// the MATCH destructor, MATCH vf0) are not ported here: they belong to
// relay W2-MA, an adapter that runs the verified engine of src/core by
// address. 0061a7e0 calls them through R.call, so until W2-MA registers
// them a step stops there (Unported).
//
// 0061a7e0 is also where the playable match page (P6) and the quick
// results (P7) part: see the note above its port.
//
// Conventions as in game-day-md1.js: a port is fn(R, ecx, ...stack
// arguments); E is its entry esp (R.sp when called: the return-address
// slot); callees are entered at the original's esp for the call (`at` /
// `vat` of game-rules-base.js); argument values come from the JS
// parameters (docs/game-heap.md 40). Branches the save-222 day does not
// take are ported from the disassembly and marked "untested"; code nobody
// ported stops the step by itself (Unported). Registered through
// game-load.js's PORTS.
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const B = node ? require('./game-rules-base.js') : root.CMGameRulesBase;
  const { at, vat, withRegs, saveReg } = B;

  const u32 = v => v >>> 0;
  const i8 = v => (v << 24) >> 24;
  const i16 = v => (v << 16) >> 16;

  const P = {};
  const SPEC = {};
  function def(addr, args, ret, fn, extra) {
    P[addr] = fn;
    SPEC[addr] = Object.assign({ args, ret }, extra || {});
  }

  const TEB = 0x0efe0000;
  const REGISTRY = 0x009824d0;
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
  // a function-static made once from the registry (009824d0, key byte at
  // `key`), guard bit `bit` of the dword `guard` (set before the call); the
  // call entered at `sp`; the SEH state at `stateAt` is `state` meanwhile
  function once(R, guard, bit, slot, key, sp, stateAt, state) {
    const m = R.m;
    if ((m.u32(guard) & bit) !== 0) return;
    m.w32(guard, m.u32(guard) | bit);
    m.w32(stateAt, state);
    m.w32(slot, u32(at(R, sp, REGISTRY, null, m.u8(key))));
    m.w32(stateAt, 0xffffffff);
  }
  // field copies: [offset, bytes] from src to dst, in order
  function copy(m, d, s, fields) {
    for (const [o, n] of fields) {
      const a = u32(s + o), b = u32(d + o);
      if (n === 1) m.w8(b, m.u8(a));
      else if (n === 2) m.w16(b, m.u16(a));
      else m.w32(b, m.u32(a));
    }
  }
  const run = (lo, hi, n) => { const o = []; for (let k = lo; k < hi; k += n) o.push([k, n]); return o; };

  // the object of a virtually inherited base: [p+4] is the vbtable, its
  // dword +4 the offset from p+4
  const vbase = (m, p) => u32(p + 4 + m.u32(u32(m.u32(u32(p + 4)) + 4)));

  // ---------------------------------------------------------------------
  // record copies (the match's stats record, MATCH_STATS, 0x12bc bytes)
  // ---------------------------------------------------------------------

  // 007b16d0 (thiscall; src; ret 4): the fixture's fields copied one by
  // one (gaps left as they are). eax = the src dword +0x54.
  const F16D0 = [[4, 4], [8, 4], [0xc, 1], [0x10, 4], [0x14, 4], [0x18, 4], [0x1c, 4], [0x20, 4],
    [0x2a, 2], [0x28, 2], [0x2c, 1], [0x36, 2], [0x34, 2], [0x38, 2], [0x3c, 4], [0x40, 4], [0x44, 4],
    [0x48, 1], [0x49, 1], [0x4a, 1], [0x4c, 2], [0x4e, 1], [0x4f, 1], [0x50, 1], [0x51, 1], [0x60, 2],
    [0x5c, 4], [0x58, 4], [0x54, 4]];
  def(0x007b16d0, 1, 'u32', (R, t, s) => {
    copy(R.m, u32(t), u32(s), F16D0);
    return R.m.u32(u32(s + 0x54));
  });
  // 007b1af0 (thiscall; src; ret 4): 007b16d0, then +0x64 and the three
  // dwords +0x68 .. +0x70. eax = this.
  def(0x007b1af0, 1, 'u32', (R, t, s) => {
    const E = R.sp;
    saveReg(R, u32(E - 4), 'esi');
    at(R, u32(E - 0xc), 0x007b16d0, t, s);
    copy(R.m, u32(t), u32(s), [[0x64, 4], [0x68, 4], [0x6c, 4], [0x70, 4]]);
    return u32(t);
  });
  // 008c3990 (thiscall; src; ret 4): one player line (0x40 bytes) copied
  // field by field. eax = this.
  const F3990 = [[4, 4], [8, 1], [9, 1], [0xa, 2], ...run(0xc, 0x23, 1), [0x24, 2], [0x26, 2], [0x28, 2],
    [0x2c, 4], ...run(0x30, 0x3d, 1)];
  def(0x008c3990, 1, 'u32', (R, t, s) => { copy(R.m, u32(t), u32(s), F3990); return u32(t); });
  // 008c3d30 (thiscall; src; ret 4): one side (0x688 bytes): reset
  // (008c3870), its fields copied, then the 23 player lines (008c3990 at
  // +0xc8 + 0x40 k). eax = this.
  const F3D30 = [[4, 4], ...run(8, 0x1a, 1), [0x1e, 2], [0x20, 2], [0x1a, 2], [0x1c, 2],
    [0x22, 2], [0x24, 2], [0x26, 2], [0x28, 2], [0x2a, 2], ...run(0x2c, 0x7c, 4), [0x7c, 4], [0x84, 4],
    [0x88, 1]];
  def(0x008c3d30, 1, 'u32', (R, t, s) => {
    const m = R.m, E = R.sp;
    t = u32(t); s = u32(s);
    const X = u32(E - 0x10);
    for (const [k, r] of [[4, 'ebx'], [8, 'ebp'], [0xc, 'esi'], [0x10, 'edi']]) saveReg(R, u32(E - k), r);
    at(R, u32(X - 4), 0x008c3870, t);
    copy(m, t, s, F3D30);
    for (let i = 0; i < 11; i++) {
      copy(m, t, s, [[0x8a + 2 * i, 2], [0xa0 + 2 * i, 2]]);
    }
    copy(m, t, s, [[0xb8, 4], [0xbc, 4], [0xc0, 2], [0xc2, 2], [0xc4, 2], [0xc6, 2]]);
    for (let k = 0; k < 0x17; k++) at(R, u32(X - 8), 0x008c3990, u32(t + 0xc8 + 0x40 * k), u32(s + 0xc8 + 0x40 * k));
    return t;
  });
  // 008c4450 (thiscall on a MATCH_STATS; src; ret 4): the assignment: the
  // fixture part +4 (007b1af0), the dwords +0x78 .. +0xdc, the bytes and
  // words +0xe0 .. +0xe8 and +0x59c, 50 entries of 0x18 bytes from +0xf0,
  // both sides (008c3d30 at +0x5a0, +0xc28; the argument slot E+4 is the
  // countdown), then +0x12b8, +0x12b0, +0x12b4, +0x12b6. eax = this.
  const F4450E = [[0, 1], [1, 1], [2, 1], [4, 4], [8, 1], [0xc, 4], [0x10, 4]];
  def(0x008c4450, 1, 'u32', (R, t, s) => {
    const m = R.m, E = R.sp;
    t = u32(t); s = u32(s);
    const X = u32(E - 0x10);
    for (const [k, r] of [[4, 'ebx'], [8, 'ebp'], [0xc, 'esi'], [0x10, 'edi']]) saveReg(R, u32(E - k), r);
    at(R, u32(X - 8), 0x007b1af0, u32(t + 4), u32(s + 4));
    copy(m, t, s, [...run(0x78, 0xe0, 4), [0xe0, 1], [0xe2, 2], [0xe4, 2], [0xe6, 2], [0xe8, 1], [0x59c, 1]]);
    for (let k = 0; k < 0x32; k++) copy(m, u32(t + 0xf0 + 0x18 * k), u32(s + 0xf0 + 0x18 * k), F4450E);
    for (let k = 0, n = 2; k < 2; k++) {
      m.w32(u32(E + 4), n);
      at(R, u32(X - 8), 0x008c3d30, u32(t + 0x5a0 + 0x688 * k), u32(s + 0x5a0 + 0x688 * k));
      m.w32(u32(E + 4), --n);
    }
    copy(m, t, s, [[0x12b8, 4], [0x12b0, 4], [0x12b4, 2], [0x12b6, 2]]);
    return t;
  });

  // ---------------------------------------------------------------------
  // small look-ups
  // ---------------------------------------------------------------------

  // 004359c0 (GAME): the byte +0x10e
  def(0x004359c0, 0, 'u8', (R, t) => R.m.u8(u32(t + 0x10e)));
  // 007b1b30 (FIXTURE): al = 1 when neither club (+0x10, +0x18) has a
  // +0x20 and both have byte +0x24 = 1
  def(0x007b1b30, 0, 'u8', (R, t) => {
    const m = R.m;
    const a = m.u32(u32(t + 0x10));
    if (m.u32(u32(a + 0x20)) !== 0) return 0;
    const b = m.u32(u32(t + 0x18));
    if (m.u32(u32(b + 0x20)) !== 0) return 0;
    return m.u8(u32(a + 0x24)) === 1 && m.u8(u32(b + 0x24)) === 1 ? 1 : 0;
  });
  // 007b1bc0 (FIXTURE): 1 when the competition +4 answers its vf +0x30
  def(0x007b1bc0, 0, 'u32', (R, t) => {
    const c = R.m.u32(u32(t + 4));
    if (c === 0) return 0;
    return (vat(R, u32(R.sp - 4), c, 0x30) & 0xff) !== 0 ? 1 : 0;
  });
  // 00755950 (thiscall; a; ret 4): with a count byte +0x60 > 0 and a
  // first entry of the list +0x58 (vf +0x24 (0)): 0074ecf0(a) on the
  // first entry (a tail jump: same esp, same argument); otherwise al = 0
  def(0x00755950, 1, 'u8', (R, t, a) => {
    const m = R.m, E = R.sp;
    saveReg(R, u32(E - 4), 'esi');
    saveReg(R, u32(E - 8), 'edi');
    if (i8(m.u8(u32(t + 0x60))) <= 0) return 0;
    const l = u32(t + 0x58);
    if (u32(vat(R, u32(E - 0x10), l, 0x24, 0)) === 0) return 0;
    const f = i8(m.u8(u32(t + 0x60))) > 0 ? u32(vat(R, u32(E - 0x10), l, 0x24, 0)) : 0;
    return R.call(0x0074ecf0, f, a);
  });
  // 0074ed80 (a club, thiscall): al = 1 when its +0x1c (when set) has a
  // record (00753030) that answers its vf +0x140 and either +0x20 is 0 or
  // 00770460 on 00722090(this, &record) answers; otherwise, with byte
  // +0x24 = 1, when one of the 50 entries 00752bd0 lists (into a local
  // array) has a +0x98 and its +0x90 (1) answers 0074ecf0 (untested).
  // Frame: 0xcc bytes of locals (the record at E-0xcc, the array at
  // E-0xc8), esi saved at E-0xd0.
  def(0x0074ed80, 0, 'u8', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    saveReg(R, u32(E - 0xd0), 'esi');
    const X = u32(E - 0xd0);
    const n = m.u32(u32(t + 0x1c));
    if (n !== 0) {
      const r = u32(at(R, u32(X - 4), 0x00753030, n));
      m.w32(u32(E - 0xcc), r);
      if (r !== 0 && (vat(R, u32(X - 4), vbase(m, r), 0x140) & 0xff) !== 0) {
        if (m.u32(u32(t + 0x20)) === 0) return 1;
        const v = u32(at(R, u32(X - 0xc), 0x00722090, vbase(m, r), t, u32(E - 0xcc)));
        if ((at(R, u32(X - 4), 0x00770460, v) & 0xff) !== 0) return 1;
      }
    }
    if (m.u8(u32(t + 0x24)) !== 1) return 0;
    // untested from here
    saveReg(R, u32(X - 4), 'ebx');
    saveReg(R, u32(X - 8), 'edi');
    const Y = u32(X - 8);
    const k = i16(at(R, u32(Y - 0xc), 0x00752bd0, m.u32(u32(t + 0x1c)), 0x32, u32(E - 0xc8)));
    for (let i = 0; i < k; i++) {
      const e = m.u32(u32(E - 0xc8 + 4 * i));
      if (e === 0) continue;
      const o = vbase(m, e);
      if (o === 0) continue;
      if (u32(vat(R, u32(Y - 4), o, 0x98)) === 0) continue;
      const c = u32(vat(R, u32(Y - 8), o, 0x90, 1));
      if ((at(R, u32(Y - 8), 0x0074ecf0, c, 1) & 0xff) !== 0) return 1;
    }
    return 0;
  });

  // ---------------------------------------------------------------------
  // MATCH_DAY: can the fixture be played today
  // ---------------------------------------------------------------------

  // 00616bd0 (MATCH_DAY; fixture; ret 4): the squad list +0x60 (i16 count
  // +0x68): the first entry whose object's clubs (+0x10, +0x18) are the
  // fixture's; eax = the entry, or 0
  def(0x00616bd0, 1, 'u32', (R, t, f) => {
    const m = R.m, E = R.sp;
    for (const [k, r] of [[4, 'ebx'], [8, 'ebp'], [0xc, 'esi'], [0x10, 'edi']]) saveReg(R, u32(E - k), r);
    const X = u32(E - 0x10);
    for (let i = 0; i < i16(m.u16(u32(t + 0x68))); i = i16(i + 1)) {
      const e = u32(withRegs(R, { ebx: u32(f), ebp: u32(t), esi: u32(t + 0x60), edi: u32(i) },
        () => vat(R, u32(X - 8), u32(t + 0x60), 0x24, u32(i))));
      const o = m.u32(e);
      if (m.u32(u32(o + 0x10)) === m.u32(u32(f + 0x10)) && m.u32(u32(o + 0x18)) === m.u32(u32(f + 0x18))) return e;
    }
    return 0;
  });

  // 006172a0 (MATCH_DAY; fixture; ret 4): al = 0 when the fixture already
  // has a squad entry (00616bd0) or either club (+0x10, +0x18) answers
  // 0074ecf0(1); al = 1 when the results object 00d51850 (009824d0 on the
  // key 00d0d321, made once) has 005abda0 != 0; otherwise al = 1 when
  // 006168f0 answers 0. Frame: the SEH record, esi and edi saved (body esp
  // E-0x14).
  def(0x006172a0, 1, 'u8', (R, t, f) => {
    const m = R.m, E = R.sp;
    const done = seh(R, E, 0x00a67b2e);
    saveReg(R, u32(E - 0x10), 'esi');
    saveReg(R, u32(E - 0x14), 'edi');
    const X = u32(E - 0x14);
    once(R, 0x00d51854, 1, 0x00d51850, 0x00d0d321, u32(X - 8), u32(E - 4), 0);
    const r = withRegs(R, { esi: u32(f), edi: u32(t) }, () => {
      if (u32(at(R, u32(X - 8), 0x00616bd0, t, f)) !== 0) return 0;
      if ((at(R, u32(X - 4), 0x005abda0, m.u32(0x00d51850)) & 0xffff) !== 0) return 1;
      for (const k of [0x10, 0x18]) {
        const c = m.u32(u32(f + k));
        if (c !== 0 && (at(R, u32(X - 8), 0x0074ecf0, c, 1) & 0xff) !== 0) return 0;
      }
      return (at(R, u32(X - 8), 0x006168f0, t, f) & 0xff) === 0 ? 1 : 0;
    });
    done();
    return r;
  });

  // 00616ca0 (MATCH_DAY; fixture, kind; ret 8): al = 1 when the fixture
  // may be played now, 0 when not. GAME 00d51848 (key 00d0d309) and the
  // list 00d51844 (key 00d0d30d) made once. 1 at once when GAME's byte
  // +0x10e (004359c0) is clear or the date at 00d54fa4 is after the game
  // date. 0 when either club (+0x10, +0x18) answers 0074ecf0(1) or its
  // nation-like +0x1c entry answers 00755950(1). Then, both clubs' +0x48
  // against 0x1482 (kind 3 and 4 refused above it) and 0074ed80 when the
  // fixture is a 007b1b30 one, the competition +4 (+0x48 / +0x4c) and the
  // stage +0x3c (vf +8: 0x14, and 0x12 / 0x11 when the competition +0x60
  // is above 8) otherwise; three competition ids (vf +8) refused; the
  // competition's vf +0x58 / +0x5c when the machine class (009b08c0) is not
  // 4 give 1. The list 00d51844 (+0x10 entries, vf +0x24 on +8): an entry
  // whose object (virtual base, vf +0x90) belongs with either club refuses,
  // and so does one in the same place (+0x20) with the same +0x30. Then the
  // competition's +0x4c (vf +0x20 (1)) decides when it is set (with the
  // stage again); otherwise the clubs' +0x48 sum (0x2ee0) and the away
  // club's +0x48 (0x1c52). Frame: the SEH record, ebx, ebp, esi, edi saved
  // (body esp E-0x1c); the kind's argument slot E+8 is reused as a local.
  def(0x00616ca0, 2, 'u8', (R, t, f, kind) => {
    const m = R.m, E = R.sp;
    t = u32(t); f = u32(f);
    const done = seh(R, E, 0x00a67b0c);
    for (const [k, r] of [[0x10, 'ebx'], [0x14, 'ebp'], [0x18, 'esi'], [0x1c, 'edi']]) saveReg(R, u32(E - k), r);
    const X = u32(E - 0x1c);
    const C0 = u32(X - 4), C1 = u32(X - 8);
    once(R, 0x00d5184c, 1, 0x00d51848, 0x00d0d309, C1, u32(E - 4), 0);
    once(R, 0x00d5184c, 2, 0x00d51844, 0x00d0d30d, C1, u32(E - 4), 1);
    const r = (() => {
      if ((at(R, C0, 0x004359c0, m.u32(0x00d51848)) & 0xff) === 0) return 1;
      const ya = m.u16(0x00d54faa), yg = m.u16(0x00d54f9e);
      if (ya > yg) return 1;
      if (ya === yg) {
        const da = i16(m.u16(0x00d54fa8)), dg = i16(m.u16(0x00d54f9c));
        if (da > dg) return 1;
        if (da === dg && i8(m.u8(0x00d54fac)) > i8(m.u8(0x00d54fa0))) return 1;
      }
      const c1 = () => m.u32(u32(f + 0x10)), c2 = () => m.u32(u32(f + 0x18));
      if ((at(R, C1, 0x0074ecf0, c1(), 1) & 0xff) !== 0) return 0;
      if ((at(R, C1, 0x0074ecf0, c2(), 1) & 0xff) !== 0) return 0;
      for (const c of [c1, c2]) {
        if (u32(at(R, C0, 0x0074d2e0, c())) !== 0) {
          const n = u32(at(R, C1, 0x0074d2e0, c()));
          if ((at(R, C1, 0x00755950, n, 1) & 0xff) !== 0) return 0;
        }
      }
      const big = () => i16(m.u16(u32(c1() + 0x48))) > 0x1482 || i16(m.u16(u32(c2() + 0x48))) > 0x1482;
      const k = m.u8(u32(E + 8));
      const stage = () => {
        const s = m.u32(u32(f + 0x3c));
        if (s === 0) return -1;
        if (u32(vat(R, C0, s, 8)) === 0x14) return 0;
        if (i16(m.u16(u32(m.u32(u32(f + 4)) + 0x60))) <= 8) return -1;
        if (u32(vat(R, C0, m.u32(u32(f + 0x3c)), 8)) === 0x12) return 0;
        if (u32(vat(R, C0, m.u32(u32(f + 0x3c)), 8)) === 0x11) return 0;
        return -1;
      };
      if ((at(R, C0, 0x007b1b30, f) & 0xff) !== 0) {
        if (big() && (k === 3 || k === 4)) return 0;                   // untested
        if ((at(R, C0, 0x0074ed80, c1()) & 0xff) !== 0) return 0;
        if ((at(R, C0, 0x0074ed80, c2()) & 0xff) !== 0) return 0;
        if (stage() === 0) return 0;
      } else {
        const p = m.u32(u32(f + 4));
        if (p !== 0 && m.u32(u32(p + 0x4c)) === 0 && m.u32(u32(p + 0x48)) !== 0) {
          if (big() && (k === 3 || k === 4)) return 0;
          if (stage() === 0) return 0;
        }
      }
      let p = m.u32(u32(f + 4));
      if (p !== 0) {
        const id = u32(vat(R, C0, p, 8));
        if (id === 0x1aa4e || id === 0x214db || id === 0x2381d) return 0;
      }
      p = m.u32(u32(f + 4));
      if (p !== 0) {
        if ((vat(R, C0, p, 0x58) & 0xff) !== 0 && (at(R, C0, 0x009b08c0, null) & 0xff) !== 4) return 1;
        if ((vat(R, C0, m.u32(u32(f + 4)), 0x5c) & 0xff) !== 0 && (at(R, C0, 0x009b08c0, null) & 0xff) !== 4) return 1;
      }
      // the list 00d51844: eax (the index pushed) keeps the upper half of
      // the last value the loop left in it (movsx ax, bl)
      let eax = 0;
      for (let bl = 0; i16(bl) < i16(m.u16(u32(m.u32(0x00d51844) + 0x10))); bl = i8(bl + 1)) {
        const l = m.u32(0x00d51844);
        const e = u32(vat(R, C1, u32(l + 8), 0x24, eax));
        const obj = () => u32(vat(R, C0, vbase(m, e), 0x90));
        eax = obj();
        if (eax !== 0) {
          for (const c of [c1, c2]) {
            const a = u32(at(R, C0, 0x0074d2e0, obj()));
            m.w32(u32(E + 8), a);
            if (u32(at(R, C0, 0x0074d2e0, c())) === a) return 0;
          }
          const a1 = c1(), a2 = c2();
          if (m.u32(u32(a1 + 0x20)) !== m.u32(u32(a2 + 0x20))) eax = a1;
          else {
            eax = 0;
            for (const c of [c1, c2]) {
              eax = c();
              if (m.u32(u32(c() + 0x30)) === 0) continue;
              eax = u32(at(R, C0, 0x0074d2e0, obj()));
              if (eax === 0) break;
              eax = u32(at(R, C1, 0x00752b10, u32(at(R, C0, 0x0074d2e0, obj())), m.u32(u32(c1() + 0x20))));
              if (eax === 0) break;
              eax = u32(at(R, C1, 0x00752b10, u32(at(R, C0, 0x0074d2e0, obj())), m.u32(u32(c1() + 0x20))));
              if (m.u32(u32(eax + 0x30)) === m.u32(u32(c() + 0x30))) return 0;
            }
          }
        }
        eax = u32((eax & 0xffff0000) | (i8(bl + 1) & 0xffff));
      }
      p = m.u32(u32(f + 4));
      if (p !== 0 && (vat(R, C0, p, 0x5c) & 0xff) === 0 && u32(vat(R, C0, m.u32(u32(f + 4)), 8)) !== 0x19867 &&
        m.u32(u32(m.u32(u32(f + 4)) + 0x4c)) !== 0 &&
        ((at(R, C0, 0x007b1bc0, f) & 0xff) !== 0 || (vat(R, C0, m.u32(u32(f + 4)), 0x34) & 0xff) !== 0)) {
        const q = () => m.u32(u32(m.u32(u32(f + 4)) + 0x4c));
        if (u32(vat(R, C1, q(), 0x20, 1)) === 0) return 1;
        if (stage() === 0) return 0;
        const v = u32(vat(R, C1, q(), 0x20, 1));
        return m.u8(u32(v + 0x15)) === 0 ? 1 : 0;
      }
      const h = i16(m.u16(u32(c2() + 0x48)));
      if (i16(m.u16(u32(c1() + 0x48))) + h > 0x2ee0) return 0;
      if (h > 0x1c52) return 0;
      return 1;
    })();
    done();
    return r;
  });

  // ---------------------------------------------------------------------
  // before and after the match
  // ---------------------------------------------------------------------

  // 007b4840 (FIXTURE): 007b31a0(this + 0x54) on this
  def(0x007b4840, 0, 'u32', (R, t) => u32(at(R, u32(R.sp - 8), 0x007b31a0, t, u32(t + 0x54))));
  // 006bae00 (TRAINING_MANAGER::update_fixture; fixture; ret 4): 006ba760
  // on each club (+0x10, +0x18); a missing club is reported (00981500
  // with the texts 00c018c4 / 00c01888)
  def(0x006bae00, 1, 'u32', (R, t, f) => {
    const m = R.m, E = R.sp;
    saveReg(R, u32(E - 4), 'esi');
    saveReg(R, u32(E - 8), 'edi');
    const X = u32(E - 8);
    let eax = 0;
    for (const [k, msg] of [[0x10, 0x00c018c4], [0x18, 0x00c01888]]) {
      const c = m.u32(u32(f + k));
      if (c !== 0) eax = u32(at(R, u32(X - 8), 0x006ba760, t, c));
      else eax = u32(at(R, u32(X - 0x10), 0x00981500, null, 1, msg, 0));   // untested
    }
    return eax;
  });
  // 00616980 (MATCH_DAY; fixture; ret 4): the training manager 00d5183c
  // (key 00d0d31f, made once); 007b4840 on the fixture, then the training
  // manager's 006bae00(fixture). Frame: the SEH record, esi saved (body esp
  // E-0x10).
  def(0x00616980, 1, 'u32', (R, t, f) => {
    const m = R.m, E = R.sp;
    const done = seh(R, E, 0x00a67abe);
    saveReg(R, u32(E - 0x10), 'esi');
    const X = u32(E - 0x10);
    once(R, 0x00d51840, 1, 0x00d5183c, 0x00d0d31f, u32(X - 8), u32(E - 4), 0);
    const eax = withRegs(R, { esi: u32(f) }, () => {
      at(R, u32(X - 4), 0x007b4840, f);
      return u32(at(R, u32(X - 8), 0x006bae00, m.u32(0x00d5183c), f));
    });
    done();
    return eax;
  });

  // 006a7f40 (on the team tactics store, 006a6000; MATCH; ret 4): for both
  // sides of the match (MATCH +0x88 + 4 side): with a squad +0x444 and a
  // team +0x4a8, and the other side's team, the store's list +0x28 is
  // searched (functor vftable 00bfe8b8: the entry whose +4 is the team);
  // a new TEAM_LAST_TACTICS (0x4bc bytes, 006a7c50(team)) is added (vf +4)
  // when there is none. On the entry (vf +0x24): its TACTICS_INFO +0xe0
  // set from the squad +0x8f0 (008bd120), the 23 selected players
  // (008c5180 on +0xc: the person's id, -1), the captain-like +0xd0 from
  // the squad byte +0x8e4, +8 = the other team, the text +0xe6 (a STRING
  // made from 00bfe980 with the other team's name and the game date); a
  // TACTICS_INFO whose 008be690 is above 0 gets 008bef10(3).
  // Frame: the SEH record (state at E-4); S = E-0x508 after the pushes;
  // locals S+0x12 (side), S+0x13 (the formation byte), S+0x14 (the other
  // team), S+0x18 (side, sign-extended), S+0x1c (the new entry, then the
  // entry's TACTICS_INFO +0xe0: stored right after a push, so 008be690 /
  // 008bef10 always run on the TACTICS_INFO), S+0x20 (the squad),
  // S+0x24 (STRING), S+0x30 (the player loop's byte; pushed as a dword),
  // S+0x34 / S+0x38 (the functor), S+0x3c (this), S+0x40 (a
  // TEAM_LAST_TACTICS, 006a7c50(0), +4 = the team).
  def(0x006a7f40, 1, 'u32', (R, t, mt) => {
    const m = R.m, E = R.sp;
    t = u32(t); mt = u32(mt);
    const done = seh(R, E, 0x00a6bada);
    saveReg(R, u32(E - 0x4fc), 'esi');
    m.w32(u32(E - 0x4cc), t);
    if (mt === 0) { done(); return m.u32(TEB); }                       // untested: eax = fs:[0]
    const S = u32(E - 0x508);
    saveReg(R, u32(E - 0x500), 'ebx');
    saveReg(R, u32(E - 0x504), 'ebp');
    saveReg(R, u32(E - 0x508), 'edi');
    at(R, u32(S - 8), 0x006a7c50, u32(S + 0x40), 0);
    m.w32(u32(E - 4), 0);
    at(R, u32(S - 4), 0x0097ac30, u32(S + 0x24));
    m.w32(u32(S + 0x24), 0x00ab53f8);
    m.w8(u32(E - 4), 1);
    for (let side = 0; side < 2; side++) {
      m.w8(u32(S + 0x12), side);
      const team = m.u32(u32(mt + 0x88 + 4 * side));
      m.w32(u32(S + 0x18), side);
      const sq = m.u32(u32(team + 0x444));
      m.w32(u32(S + 0x20), sq);
      if (sq === 0) continue;
      const tm = m.u32(u32(team + 0x4a8));
      if (tm === 0) continue;
      const other = side === 0 ? m.u32(u32(m.u32(u32(mt + 0x8c)) + 0x4a8))
        : m.u32(u32(m.u32(u32(mt + 0x84 + 4 * side)) + 0x4a8));
      m.w32(u32(S + 0x14), other);
      if (other === 0) continue;
      const self = m.u32(u32(E - 0x4cc));
      const L = u32(self + 0x28);
      m.w32(u32(S + 0x44), tm);
      m.w32(u32(S + 0x34), 0x00bfe8b8);
      m.w32(u32(S + 0x38), u32(S + 0x40));
      let idx = -1;
      if (m.u32(u32(self + 0x2c)) !== 0) {
        const n = i16(m.u16(u32(L + 8))) - 1;
        for (let i = 0; i <= n; i++) {
          const arr = m.u32(u32(L + 4));
          if ((vat(R, u32(S - 8), u32(S + 0x34), 0, u32(arr + 4 * i)) & 0xff) !== 0) { idx = i; break; }
        }
      }
      if (i16(idx) === -1) {
        const p = u32(at(R, u32(S - 8), 0x009740c0, null, 0x4bc));
        m.w32(u32(S + 0x1c), p);
        m.w8(u32(E - 4), 2);
        const o = p !== 0 ? u32(at(R, u32(S - 8), 0x006a7c50, p, tm)) : 0;
        m.w8(u32(E - 4), 1);
        idx = u32(vat(R, u32(S - 8), L, 4, o));
      }
      const e = u32(vat(R, u32(S - 8), L, 0x24, u32(idx)));
      if (e === 0) continue;
      // the push of 0x8f0 + squad shifts esp: the store goes to S+0x1c
      m.w32(u32(S + 0x1c), u32(e + 0xe0));
      at(R, u32(S - 8), 0x008bd120, u32(e + 0xe0), u32(sq + 0x8f0));
      for (let k = 0; k < 0x17; k++) {
        m.w8(u32(S + 0x30), k);
        const tk = m.u32(u32(mt + 0x88 + 4 * side));
        let id = 0xffffffff;
        if (tk !== 0) {
          const pl = m.u32(u32(tk + 0x44c + 4 * k));
          const ps = pl !== 0 ? m.u32(u32(pl + 0x788)) : 0;
          if (ps !== 0) id = m.u32(u32(ps + 8));
        }
        at(R, u32(S - 0xc), 0x008c5180, u32(e + 0xc), m.u32(u32(S + 0x30)), id);
      }
      const cap = i8(m.u8(u32(m.u32(u32(S + 0x20)) + 0x8e4)));
      let c = 0xffffffff;
      if (cap >= 0) {
        const tk = m.u32(u32(mt + 0x88 + 4 * side));
        const ps = m.u32(u32(m.u32(u32(tk + 0x4cc + 4 * cap)) + 0x788));
        if (ps !== 0) c = m.u32(u32(ps + 8));
      }
      m.w32(u32(e + 0xd0), c);
      const ot = m.u32(u32(S + 0x14));
      const s = u32(S + 0x24);
      m.w32(u32(e + 8), ot);
      at(R, u32(S - 8), 0x0097cef0, s, 0x00bfe980);
      at(R, u32(S - 0x10), 0x00979650, s, 1, u32(ot + 0xc), 0);
      at(R, u32(S - 0x10), 0x00979650, s, 1, 0x00d54f98, 0xffffffff);
      at(R, u32(S - 8), 0x0097ab00, u32(e + 0xe6), s);
      const nw = m.u32(u32(S + 0x1c));
      if (nw !== 0 && i8(at(R, u32(S - 4), 0x008be690, nw) & 0xff) > 0) {
        m.w8(u32(S + 0x13), 3);
        at(R, u32(S - 8), 0x008bef10, nw, u32(S + 0x13));
      }
    }
    m.w32(u32(S + 0x24), 0x00ab53f8);
    m.w8(u32(E - 4), 3);
    at(R, u32(S - 4), 0x009c58d0, u32(S + 0x24));
    m.w8(u32(E - 4), 0);
    at(R, u32(S - 4), 0x0097acb0, u32(S + 0x24));
    m.w32(u32(E - 4), 4);
    const eax = at(R, u32(S - 4), 0x0041bba0, u32(S + 0x4c));
    done();
    return eax === undefined ? 0 : u32(eax);
  });
  // 006a6090 (the functor of 006a7f40, vftable 00bfe8b8 vf0; pointer to an
  // entry; ret 4): al = 1 when the entry is set and its +4 is the team the
  // functor points at (+4 of the object at this+4)
  def(0x006a6090, 1, 'u8', (R, t, p) => {
    const m = R.m;
    const e = m.u32(u32(p));
    if (e === 0) return 0;
    return m.u32(u32(e + 4)) === m.u32(u32(m.u32(u32(t + 4)) + 4)) ? 1 : 0;
  });
  // 008c5180 (TACTICS_INFO::set_selected_player; i, id; ret 8): 0 <= i <
  // 23 (signed byte): +4 + 4 i = id; otherwise reported (00981500 with
  // 00c42728)
  def(0x008c5180, 2, null, (R, t, i, id) => {
    const k = i8(i);
    if (k >= 0 && k < 0x17) { R.m.w32(u32(t + 4 + 4 * k), u32(id)); return; }
    at(R, u32(R.sp - 0xc), 0x00981500, null, 1, 0x00c42728, 0);       // untested
  });
  // 008be690 (TACTICS): the 11 slots of 0x52 bytes from +0x64: al counts
  // the slots whose word +0x64 is 0; a slot whose word +0x66 is 0 gets
  // the +0x64 word
  def(0x008be690, 0, 'u8', (R, t) => {
    const m = R.m;
    saveReg(R, u32(R.sp - 4), 'esi');
    let al = 0;
    for (let k = 0, p = u32(t + 0x66); k < 0xb; k++, p = u32(p + 0x52)) {
      const d = m.u16(u32(p - 2));
      if (d === 0) al = (al + 1) & 0xff;
      if (m.u16(p) === 0) m.w16(p, d);
    }
    return al;
  });

  // 0061a120 (MATCH_DAY; MATCH, a; ret 8): the statics 00d5187c (key
  // 00d0d30c), 00d51878 (its +8), 00d51874 (key 00d0d31d), 00d51870 (key
  // 00d0d315), made once (bits 1, 2, 4, 8 of 00d51880). MATCH::after_match
  // (008ddb30, W2-MA) and 00618f10 on the match; the match stats manager
  // (007ce5e0 on 00d51878: its +0x5d4) adds the match's record +0x90
  // (007e04a0(MATCH, record, a)); then 0060d050(MATCH, record + 4) on
  // 00d51874. Frame: the SEH record, esi and edi saved (body esp E-0x14).
  def(0x0061a120, 2, 'u32', (R, t, mt, a) => {
    const m = R.m, E = R.sp;
    const done = seh(R, E, 0x00a67d5a);
    saveReg(R, u32(E - 0x10), 'esi');
    saveReg(R, u32(E - 0x14), 'edi');
    const X = u32(E - 0x14);
    once(R, 0x00d51880, 1, 0x00d5187c, 0x00d0d30c, u32(X - 8), u32(E - 4), 0);
    if ((m.u32(0x00d51880) & 2) === 0) {
      m.w32(0x00d51880, m.u32(0x00d51880) | 2);
      m.w32(0x00d51878, m.u32(u32(m.u32(0x00d5187c) + 8)));
    }
    once(R, 0x00d51880, 4, 0x00d51874, 0x00d0d31d, u32(X - 8), u32(E - 4), 1);
    once(R, 0x00d51880, 8, 0x00d51870, 0x00d0d315, u32(X - 8), u32(E - 4), 2);
    const eax = withRegs(R, { esi: u32(mt), edi: u32(t) }, () => {
      if (u32(mt) !== 0) {
        at(R, u32(X - 4), 0x008ddb30, mt);
        at(R, u32(X - 8), 0x00618f10, t, mt);
      }
      const rec = m.u32(u32(mt + 0x90));
      const sm = u32(at(R, u32(X - 0x10), 0x007ce5e0, m.u32(0x00d51878)));
      at(R, u32(X - 0x10), 0x007e04a0, sm, mt, rec, a);
      return u32(at(R, u32(X - 0xc), 0x0060d050, m.u32(0x00d51874), mt, u32(m.u32(u32(mt + 0x90)) + 4)));
    });
    done();
    return eax;
  });
  // 007ce5e0: the dword +0x5d4
  def(0x007ce5e0, 0, 'u32', (R, t) => R.m.u32(u32(t + 0x5d4)));

  // ---------------------------------------------------------------------
  // 0061a7e0 play_fixture (MATCH_DAY; fixture, kind, a3, live; ret 0x10)
  //
  // The split between the playable match page (P6) and the quick results
  // (P7) is here, at 0061ab55: after the MATCH is built (008e9170) and set
  // up (008e97c0) and the teams' last tactics noted (006a7f40), MATCH +8
  // (the "shown" byte the set-up decides) chooses:
  //   - MATCH +8 = 0: a shown match: 00617380 (the screen), MATCH::start
  //     (008e01d0 (0, 0)), and with `live` set the MATCH stays pending in
  //     00d5188c / 00d51888 (the fixture) and play_fixture returns 0; the
  //     next call with a pending MATCH finishes it (MATCH::simulate 008e3100
  //     with (5, -1, -1, -1, x)) and the post-match part runs then.
  //   - otherwise: MATCH::start (008e01d0 (0, 1)) and the quick result
  //     (008ddcf0), and the post-match part at once.
  // Our page hooks in at that branch: a fixture the human watches takes the
  // first arm (the page drives MATCH::simulate tick by tick and comes back
  // to the pending call); every other fixture takes the second, which is
  // what src/core/quick-result.js / src/io/quick-run.js pack (P7). Nothing
  // of the page is wired here.
  //
  // Frame: the SEH record (state at E-4); S = E-0xa0 after the pushes
  // (ebx, ebp, esi, edi saved at S+0xc, +8, +4, +0). Locals: S+0x10 and
  // S+0x1c two STRINGs (0097ac30, vftable 00ab53f8), S+0x28 the dword
  // whose low byte is 00616ca0's answer (passed whole to 008e97c0: its
  // upper bytes are what the stack held), S+0x2c the new block, S+0x30 a
  // text (vftable 00ab60ac), S+0x40 a STRING list, S+0x4c .. S+0x54 the
  // triple passed to 008e97c0 (00add728, two random numbers 00994c90 % 0x239
  // and % 0x10e), S+0x58 a text. eax: the result object (the record's +4
  // vf +0xc) or 0.
  // ---------------------------------------------------------------------
  def(0x0061a7e0, 4, 'u32', (R, t, fx, kind, a3, live) => {
    const m = R.m, E = R.sp;
    t = u32(t); fx = u32(fx);
    const done = seh(R, E, 0x00a67eb3);
    const S = u32(E - 0xa0);
    saveReg(R, u32(S + 0xc), 'ebx');
    saveReg(R, u32(S + 8), 'ebp');
    saveReg(R, u32(S + 4), 'esi');
    saveReg(R, u32(S + 0), 'edi');
    const st = v => m.w8(u32(E - 4), v);
    const C0 = u32(S - 4), C1 = u32(S - 8), C2 = u32(S - 0xc), C3 = u32(S - 0x10), C4 = u32(S - 0x14), C5 = u32(S - 0x18);
    const regs = esi => ({ ebx: fx, ebp: t, esi: u32(esi), edi: u32(kind) });
    // once: GAME-like 00d51894 (key 00d0d321) and 00d51890 (key 00d0d309)
    if ((m.u8(0x00d51898) & 1) === 0) {
      m.w32(0x00d51898, m.u32(0x00d51898) | 1);
      m.w32(u32(E - 4), 0);
      m.w32(0x00d51894, u32(withRegs(R, { ebp: t }, () => at(R, C1, REGISTRY, null, m.u8(0x00d0d321)))));
      m.w32(u32(E - 4), 0xffffffff);
    }
    if ((m.u8(0x00d51898) & 2) === 0) {
      m.w32(0x00d51898, m.u32(0x00d51898) | 2);
      m.w32(u32(E - 4), 1);
      m.w32(0x00d51890, u32(withRegs(R, { ebp: t }, () => at(R, C1, REGISTRY, null, m.u8(0x00d0d309)))));
      m.w32(u32(E - 4), 0xffffffff);
    }
    const ra = u32(withRegs(R, { ebp: t }, () => at(R, C0, 0x00994c90, null))) % 0x239;
    const rb = u32(withRegs(R, { ebp: t, esi: ra }, () => at(R, C0, 0x00994c90, null))) % 0x10e;
    m.w32(u32(S + 0x4c), 0x00add728);
    m.w32(u32(S + 0x54), ra);
    m.w32(u32(S + 0x50), rb);
    m.w32(u32(E - 4), 2);
    withRegs(R, { ebp: t, esi: ra }, () => at(R, C0, 0x0097ac30, u32(S + 0x10)));
    m.w32(u32(S + 0x10), 0x00ab53f8);
    st(3);
    withRegs(R, { ebp: t, esi: 0x00ab53f8 }, () => at(R, C0, 0x0097ac30, u32(S + 0x1c)));
    m.w32(u32(S + 0x1c), 0x00ab53f8);
    st(4);
    const strings = () => {
      st(3);
      withRegs(R, regs(m.u32(0x00d5188c) || 0), () => at(R, C0, 0x00401290, u32(S + 0x1c)));
      st(2);
      withRegs(R, regs(0), () => at(R, C0, 0x00401290, u32(S + 0x10)));
    };
    const ok = u8 => u8 & 0xff;
    const can = withRegs(R, regs(0x00ab53f8), () => at(R, C2, 0x00616ca0, t, fx, kind));
    m.w8(u32(S + 0x28), ok(can));
    let mt;                                   // the MATCH (esi from 0061ab26 on)
    const pending = m.u32(0x00d5188c);
    if (pending !== 0) {
      // untested: a shown match is waiting
      mt = pending;
      const pf = m.u32(0x00d51888);
      if (fx !== pf) {
        withRegs(R, regs(mt), () => at(R, C4, 0x0061a7e0, t, pf, kind, 1, 0));
        m.w32(0x00d5188c, 0);
        m.w32(0x00d51888, 0);
      } else {
        if (ok(live) !== 0) {
          withRegs(R, regs(mt), () => at(R, C5, 0x008e3100, pending, 5, 0xffffffff, 0xffffffff, 0xffffffff,
            u32(m.u32(u32(pending + 0xb0)) + 0xc8)));
          if ((m.u32(u32(mt + 0x6c8)) >>> 3 & 1) === 0) { strings(); done(); return 0; }
        } else {
          withRegs(R, regs(mt), () => at(R, C5, 0x008e3100, pending, 5, 0xffffffff, 0xffffffff, 0xffffffff, 0xffffffff));
        }
        m.w32(0x00d5188c, 0);
        m.w32(0x00d51888, 0);
      }
    } else {
      let esi0 = 0x00ab53f8;
      if (m.u8(0x00d51884) === 0) {
        // untested: the once-made list of the two texts
        esi0 = 0x00ab60ac;
        withRegs(R, regs(0x00ab53f8), () => {
          at(R, C0, 0x00980d00, u32(S + 0x40));
          m.w32(u32(S + 0x30), 0x00ab60ac);
          at(R, C1, 0x00401090, u32(S + 0x30), 0x00bea394);
          st(6);
          const a = u32(at(R, C1, 0x00981770, u32(S + 0x58), 0x00bf4c44));
          st(7);
          at(R, C2, 0x00980720, u32(S + 0x40), a, u32(S + 0x30));
          m.w32(u32(S + 0x30), 0x00ab60ac);
          at(R, C1, 0x00401090, u32(S + 0x30), 0x00bea394);
          st(8);
          const b = u32(at(R, C1, 0x00981770, u32(S + 0x58), 0x00bf4c38));
          st(9);
          at(R, C2, 0x00980720, u32(S + 0x40), b, u32(S + 0x30));
          m.w8(0x00d51884, 1);
          st(4);
          at(R, C0, 0x0097f700, u32(S + 0x40));
        });
      }
      const stop = withRegs(R, regs(esi0), () => {
        if ((vat(R, C0, fx, 0) & 0xff) !== 0 && i8(at(R, C3, 0x007b1be0, fx, 0, 0, 0) & 0xff) > -1) return true;
        if (ok(a3) !== 0 && (at(R, C1, 0x006172a0, t, fx) & 0xff) === 0) {
          // untested: not to be played
          if (ok(live) !== 0) {
            const r = at(R, C0, 0x00617bd0, t) & 0xff;
            if (r === 0) { m.w8(u32(t + 0x70), r); at(R, C0, 0x00616860, t); }
            return true;
          }
          if (u32(at(R, C1, 0x00616bd0, t, fx)) !== 0) {
            const p = u32(at(R, C1, 0x009740c0, null, 0x74));
            m.w32(u32(S + 0x28), p);
            st(0xa);
            const o = p !== 0 ? u32(at(R, C1, 0x00616b00, p, fx)) : 0;
            st(4);
            if (o !== 0) vat(R, C1, u32(t + 0x24), 4, o);
            return true;
          }
        }
        return false;
      });
      if (stop) { strings(); done(); return 0; }
      withRegs(R, regs(esi0), () => at(R, C1, 0x00616980, t, fx));
      const blk = u32(withRegs(R, regs(esi0), () => at(R, C1, 0x009740c0, null, 0xa0f90)));
      if (blk !== 0) m.fill(blk, 0xa0f90, 0);
      m.w32(u32(S + 0x2c), blk);
      st(0xb);
      mt = blk !== 0 ? u32(withRegs(R, { ebx: fx, ebp: t, esi: esi0, edi: blk }, () => at(R, C1, 0x008e9170, blk, 0))) : 0;
      st(4);
      withRegs(R, { ebx: fx, ebp: t, esi: mt, edi: blk }, () => {
        at(R, C4, 0x008e97c0, mt, fx, u32(S + 0x4c), m.u32(u32(S + 0x28)), 0);
        const store = u32(at(R, C1, 0x006a6000, null, mt));
        at(R, C1, 0x006a7f40, store, mt);
      });
      if (m.u8(u32(mt + 8)) === 0) {
        // untested: a shown match (the page's arm)
        const r = withRegs(R, { ebx: fx, ebp: t, esi: mt, edi: blk }, () => {
          at(R, C2, 0x00617380, t, mt, 0);
          at(R, C2, 0x008e01d0, mt, 0, 0);
          if (ok(live) !== 0) {
            m.w32(0x00d51888, fx);
            m.w32(0x00d5188c, mt);
            return 0;
          }
          at(R, C5, 0x008e3100, mt, 5, 0xffffffff, 0xffffffff, 0xffffffff, 0xffffffff);
          return 1;
        });
        if (r === 0) { strings(); done(); return 0; }
      } else {
        withRegs(R, { ebx: fx, ebp: t, esi: mt, edi: blk }, () => {
          at(R, C2, 0x008e01d0, mt, 0, 1);
          at(R, C0, 0x008ddcf0, mt);
        });
      }
    }
    // the post-match part (0061abd6)
    const edi = m.u32(u32(S + 0x2c));
    const res = withRegs(R, { ebx: fx, ebp: t, esi: mt, edi }, () => {
      if (m.u16(u32(t + 0x68)) !== 0) {
        at(R, C1, 0x0042ce10, m.u32(0x00d51894), m.u32(u32(mt + 0x90)));               // untested
      }
      at(R, C2, 0x0061a120, t, mt, 0);
      const rec = m.u32(u32(mt + 0x90));
      return u32(vat(R, C0, u32(rec + 4), 0xc));
    });
    withRegs(R, { ebx: res, ebp: t, esi: mt, edi }, () => {
      vat(R, C1, u32(t + 0x24), 4, res);
      const p = u32(at(R, C1, 0x009740c0, null, 0x12bc));
      if (p !== 0) m.fill(p, 0x12bc, 0);
      m.w32(u32(S + 0x2c), p);
      st(0xc);
      const ms = p !== 0 ? u32(withRegs(R, { ebx: res, ebp: t, esi: mt, edi: p }, () => at(R, C0, 0x008c4360, p))) : 0;
      st(4);
      if (ms !== 0) {
        withRegs(R, { ebx: res, ebp: t, esi: mt, edi: ms }, () => {
          at(R, C1, 0x008c4450, ms, m.u32(u32(mt + 0x90)));
          vat(R, C1, m.u32(u32(t + 0x34)), 4, ms);
        });
      }
      vat(R, C1, mt, 0, 1);
    });
    strings();
    done();
    return res;
  });

  const api = { PORTS: P, SPEC };
  if (node && module.exports) module.exports = api;
  else root.CMGameDayMd2 = api;
})(this);
