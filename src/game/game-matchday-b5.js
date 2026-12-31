// W1-Z8: block b5 of the match-day set-up (tools/game-oracle/w1z5-blocks.tsv),
// root 006dc7b0: one side's squad for a fixture of the day. For each player
// in the side's list, his match-day record (00402410: made or re-used by
// the static manager 006de350 / 006de250, block b1 and b3 underneath) gives
// a value; a player marked by vf +0x144 goes to a container argument,
// the others are counted, checked by the player's vf +0x74 (block b4b's
// 007ce750) and sorted by position (006dc5f0). Ported from cm0304.exe
// 4.1.5; only save 2007-205 reaches it (20 calls in the D2 step
// 0043cb6e/0061c970#1).
//
// Conventions as in game-matchday.js: a port is fn(R, ecx, ...stack
// arguments); `E` is its entry esp (R.sp when called); callees are entered
// at the original's esp for the call (`at` / `vat` of game-rules-base.js).
// Compared call by call in src/test/game-matchday-b5.test.js. Branches the
// traced calls do not take are ported from the disassembly (marked
// "untested"); a callee that is not ported throws Unported by itself;
// docs/game-heap.md 52 lists them. Registered through game-load.js's PORTS.
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const B = node ? require('./game-rules-base.js') : root.CMGameRulesBase;
  const Rt = node ? require('./game-rt.js') : root.CMGameRt;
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
  // vtordisp thunks: this moved back by [this - 4], plus k, then a tail
  // jump to f
  function thunk(addr, k, f, args, ret) {
    def(addr, args, ret, (R, t, ...a) => R.call(f, u32(t - R.m.u32(u32(t - 4)) + k), ...a));
  }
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

  const GAME_DATE = 0x00d54f98;
  const CAST = 0x00a40114;

  // ---------------------------------------------------------------------
  // the player's skills by position code (vf +0x18 = 00768e00)
  // ---------------------------------------------------------------------

  // 00768e00 (thiscall; k): the signed byte k + 0xc of the record at
  // +0x90; for k 0xc .. 0x24 passed (as a signed dword) to the virtual
  // base's vf +0x1c8 (eax: its result), else al = the byte
  def(0x00768e00, 1, 'u8', (R, t, k) => {
    const m = R.m;
    const E = R.sp;
    const d = i8(k);
    const v = m.u8(u32(m.u32(u32(t + 0x90)) + d + 0xc));
    if (d < 0xc || d > 0x24) return v;
    return vat(R, u32(E - 0xc), vbase(m, t), 0x1c8, u32(i8(v)));
  });
  // 0076d370 .. 0076d400: this's vf +0x18 with a constant
  [[0x0076d370, 0], [0x0076d380, 1], [0x0076d390, 2], [0x0076d3a0, 3], [0x0076d3b0, 4], [0x0076d3c0, 5],
    [0x0076d400, 0xa]].forEach(([addr, k]) => def(addr, 0, 'u8', (R, t) => { R.m.w32(u32(R.sp - 8), addr + 7); return vat(R, u32(R.sp - 8), t, 0x18, k); }));
  // 00411e10 (thiscall): al 1 when this's vf +0x90 is 0xf or more (signed)
  def(0x00411e10, 0, 'u8', (R, t) => (i8(vat(R, u32(R.sp - 4), t, 0x90)) >= 0xf ? 1 : 0));

  // 00722130 (thiscall): this cast by 00a40114 (source type 00d0b6d4,
  // target 00d0b71c)
  def(0x00722130, 0, 'u32', (R, t) => at(R, u32(R.sp - 0x18), CAST, null, t, 0, 0x00d0b6d4, 0x00d0b71c, 0));

  // 006dc5f0 (p; ecx unused): p's position group, al:
  //   - with p's 00722130 cast r: by r's byte +8 bits 2..4 (4: 0; 8: bits
  //     0..1 1 / 3 / 2 give 1 / 2 / 3; 0xc: 4 / 5 / 6), else 7;
  //   - else by p's skills (vf +0x84 .. +0xac, 00411e10 / 00411ed0) at
  //     least 0xf: 0 .. 6, else 7.
  def(0x006dc5f0, 1, 'u8', (R, _c, p) => {
    const m = R.m;
    const E = R.sp;
    const S = u32(E - 8);
    const r = u32(at(R, S, 0x00722130, vbase(m, p)));
    if (r !== 0) {
      const al = m.u8(u32(r + 8));
      const dl = al & 0x1c, lo = al & 3;
      if (dl === 4) return 0;
      if (dl === 8) {
        if (lo === 1) return 1;
        if (lo === 3) return 2;
        if (lo === 2) return 3;
      }
      if (dl === 0xc) {
        if (lo === 1) return 4;
        if (lo === 3) return 5;
        if (lo === 2) return 6;
      }
      return 7;
    }
    const ge = slot => i8(vat(R, S, p, slot)) >= 0xf;
    if (ge(0x84)) return 0;
    if (ge(0x88) || ge(0x8c)) {
      if (ge(0xa8)) return 1;
      if (ge(0xa4)) return 2;
      if (ge(0xac)) return 3;
    }
    if (!ge(0x94) && !ge(0x98)) {
      if ((at(R, S, 0x00411e10, p) & 0xff) === 0) return 7;
    }
    if (ge(0xa8)) return 4;
    if (ge(0xa4)) return 5;
    if ((at(R, S, 0x00411ed0, p) & 0xff) === 0) return 7;   // untested
    return 6;
  });

  // ---------------------------------------------------------------------
  // the match-day record manager (static at 00d53ea4)
  // ---------------------------------------------------------------------

  // 006dd140 (thiscall; v): append v to the pointer array at +4 (count
  // byte +8, capacity byte +0xc, grown by 0x14 through 00401050 on the
  // heap 00eecc70); eax = the new count - 1
  def(0x006dd140, 1, 'u32', (R, t, v) => {
    const m = R.m;
    const E = R.sp;
    const c = m.u8(u32(t + 0xc));
    if (m.u8(u32(t + 8)) === c) {
      const n = (c + 0x14) & 0xff;
      m.w8(u32(t + 0xc), n);
      m.w32(u32(t + 4), u32(at(R, u32(E - 0x10), 0x00401050, 0x00eecc70, m.u32(u32(t + 4)), u32(i8(n) * 4))));
    }
    m.w32(u32(m.u32(u32(t + 4)) + i8(m.u8(u32(t + 8))) * 4), v);
    const k = (m.u8(u32(t + 8)) + 1) & 0xff;
    m.w8(u32(t + 8), k);
    return u32(k - 1);
  });

  // 006de220 (p; ecx unused): when [p] holds a record, its virtual base's
  // vf 0 (the deleting destructor) with 1 (untested: [p] is 0 on the
  // traced calls), then [p] = 0
  def(0x006de220, 1, null, (R, _c, p) => {
    const m = R.m;
    const o = m.u32(p);
    if (o === 0) return 0;
    const r = vat(R, u32(R.sp - 0xc), vbase(m, o), 0, 1);
    m.w32(p, 0);
    return r;
  });

  // 006de250 (thiscall; player p): p's match-day record, [p + 0x10]. It is
  // kept when its vf +8 (through the virtual base) matches p's; else item
  // u16 +0x18 of the ring at +8 (200 entries) is taken, or made (0x16c
  // bytes from 0071d440, 0076e5f0(1), set up by 006dc9f0 and stored with
  // the ring's vf +0xc); the ring index advances, and 006dd820 sets the
  // record up for p. The argument slot holds p's vf +8 after the test.
  def(0x006de250, 1, 'u32', (R, t, p) => {
    const m = R.m;
    const E = R.sp;
    const done = seh(R, E, 0x00a6e072);
    ['ebx', 'esi', 'edi'].forEach((r, j) => B.saveReg(R, u32(E - 0x10 - 4 * j), r));
    const ret = () => { done(); return m.u32(u32(p + 0x10)); };
    const S = u32(E - 0x1c);
    const o = m.u32(u32(p + 0x10));
    if (o !== 0) {
      const b = vbase(m, o);
      m.w32(u32(E + 4), u32(vat(R, S, vbase(m, p), 8)));
      if (u32(vat(R, S, b, 8)) === m.u32(u32(E + 4))) return ret();
    }
    const ring = u32(t + 8);
    let r = u32(vat(R, u32(E - 0x20), ring, 0x24, m.u16(u32(t + 0x18))));
    m.w32(u32(p + 0x10), r);
    if (r === 0) {
      const n = u32(at(R, u32(E - 0x20), 0x0071d440, ring, 0x16c));
      m.w32(u32(E + 4), n);
      m.w32(u32(E - 4), 0);
      r = n !== 0 ? u32(at(R, u32(E - 0x20), 0x0076e5f0, n, 1)) : 0;
      m.w32(u32(E - 4), 0xffffffff);
      m.w32(u32(p + 0x10), r);
      at(R, u32(E - 0x20), 0x006dc9f0, t, r);
      vat(R, u32(E - 0x28), ring, 0xc, m.u32(u32(p + 0x10)), m.u16(u32(t + 0x18)), 1);
    }
    m.w16(u32(t + 0x18), (m.u16(u32(t + 0x18)) + 1) & 0xffff);
    if (i16(m.u16(u32(t + 0x18))) >= 0xc8) m.w16(u32(t + 0x18), 0);
    at(R, u32(E - 0x24), 0x006dd820, t, m.u32(u32(p + 0x10)), p);
    return ret();
  });

  // 006de350 (thiscall): 006de250 of the static manager at 00d53ea4
  // (009824d0(byte 00d0d31b), guard bit 1 of 00d53ea8) for this
  def(0x006de350, 0, 'u32', (R, t) => {
    const m = R.m;
    const E = R.sp;
    const done = seh(R, E, 0x00a6e08e);
    if ((m.u8(0x00d53ea8) & 1) === 0) {
      m.w32(0x00d53ea8, m.u32(0x00d53ea8) | 1);
      m.w32(u32(E - 4), 0);
      m.w32(0x00d53ea4, u32(at(R, u32(E - 0x18), 0x009824d0, null, m.u8(0x00d0d31b))));
      m.w32(u32(E - 4), 0xffffffff);
    }
    const r = u32(at(R, u32(E - 0x18), 0x006de250, m.u32(0x00d53ea4), t));
    done();
    return r;
  });

  // 0072a3b0 (this = the player's base +0x1c; a): the player's match-day
  // record (006de350), then a tail jump to the vf +0x28 of the record's
  // virtual base with the same argument
  def(0x0072a3b0, 1, 'u32', (R, t, a) => {
    const r = u32(at(R, u32(R.sp - 4), 0x006de350, u32(t - 0x1c)));
    return R.vcall(vbase(R.m, r), 0x28, a);
  });
  thunk(0x00402410, 0, 0x0072a3b0, 1, 'u32');

  // 0075ee40 (this = the base +0xcc; date d, 0 for the game date): the age
  // at d: d's year (u16 +6) minus the birth year (u16 this - 0x9a), less 1
  // when the birth day (this - 0x9c) is after d's day (signed u16 compare)
  def(0x0075ee40, 1, 'u32', (R, t, d) => {
    const m = R.m;
    const q = u32(d) === 0 ? GAME_DATE : u32(d);
    const y = m.u16(u32(q + 6)) - m.u16(u32(t - 0x9a));
    return u32(i16(m.u16(u32(t - 0x9c))) > i16(m.u16(u32(q + 4))) ? y - 1 : y);
  });
  thunk(0x0076d820, 0xcc, 0x0075ee40, 1, 'u32');

  // 0074f120 (thiscall): al by the u32 +0x20: 9 -> 0x17, 10 -> 0x15,
  // 11 / 13 / 17 -> 0x13, 12 -> 0x12, 18 -> 0x14, else 0x64 (the jump
  // table at 0074f144)
  const T74F120 = { 9: 0x17, 10: 0x15, 11: 0x13, 12: 0x12, 13: 0x13, 17: 0x13, 18: 0x14 };
  def(0x0074f120, 0, 'u8', (R, t) => {
    const v = R.m.u32(u32(t + 0x20));
    return T74F120[v] !== undefined ? T74F120[v] : 0x64;
  });

  // 0074f520 (thiscall): the item after this in the list at [+0x1c] +0x58
  // (count byte +0x60), or 0 (one item, this not found, or this last).
  // The index is the low byte of an uninitialised local dword (E-4),
  // passed whole; the count is kept at E-5.
  def(0x0074f520, 0, 'u32', (R, t) => {
    const m = R.m;
    const E = R.sp;
    const own = () => m.u32(u32(t + 0x1c));
    const cl = m.u8(u32(own() + 0x60));
    m.w8(u32(E - 5), cl);
    if (cl === 1) return 0;
    let bl = 0;
    setLo(m, u32(E - 4), bl);
    if (i8(cl) <= 0) return 0;
    for (;;) {
      let e = 0;
      if (i8(bl) < i8(m.u8(u32(own() + 0x60)))) {
        e = u32(vat(R, u32(E - 0x18), u32(own() + 0x58), 0x24, m.u32(u32(E - 4))));
      }
      if (e === u32(t)) break;
      bl = (bl + 1) & 0xff;
      setLo(m, u32(E - 4), bl);
      if (!(i8(bl) < i8(cl))) return 0;
    }
    if (i8(bl) === i8(cl) - 1) return 0;
    bl = (bl + 1) & 0xff;
    setLo(m, u32(E - 4), bl);
    if (i8(bl) >= i8(m.u8(u32(own() + 0x60)))) return 0;
    return u32(vat(R, u32(E - 0x18), u32(own() + 0x58), 0x24, m.u32(u32(E - 4))));
  });

  // ---------------------------------------------------------------------
  // 006dc7b0 (thiscall; side s, counts c (8 bytes, by position group),
  // n1, n2 (bytes), container k, entry x): the root. c, n1 and n2 are
  // cleared; for each player i below s's u16 +0x64 (s's list +0x5c,
  // vf +0x24):
  //   - v = the player's vf +0x28(0) (00402410: through his match-day
  //     record), kept at E-0xa;
  //   - vf +0x144 true: k's vf +4 with the player's 00722130 cast;
  //   - else ++*n2; with x and x's +4: the player's vf +0x74(s, the game
  //     date, x, E-9, 0) must hold; then (s's +0x20 set or v >= 0x10) and
  //     v <= s's 0074f120: ++c[006dc5f0's group] (group >= 0), ++*n1.
  // Then while s's 0074d2e0 is set and its vf +0x1c false, the sides after
  // s (0074f520) are walked: not ported (0x006dc908; 0074f520 gives 0 on
  // every traced call). al 1.
  // Frame: 0xc bytes of locals (E-4: k's vftable, E-8: this), four
  // registers; calls are entered at E-0x20 minus 4 per argument.
  // ---------------------------------------------------------------------
  def(0x006dc7b0, 6, 'u8', (R, t, s, c, n1, n2, k, x) => {
    const m = R.m;
    const E = R.sp;
    const S0 = u32(E - 0x20), S1 = u32(E - 0x24);
    m.w8(n1, 0);
    m.w32(u32(E - 8), t);
    m.w8(n2, 0);
    m.w32(c, 0);
    m.w32(u32(c + 4), 0);
    m.w8(u32(E - 0xa), 0);
    for (let i = 0; i16(i) < i16(m.u16(u32(s + 0x64))); i++) {
      const p = u32(vat(R, S1, u32(s + 0x5c), 0x24, u32(i)));
      if (p === 0) continue;
      m.w8(u32(E - 0xa), vat(R, S1, vbase(m, p), 0x28, 0) & 0xff);
      if ((vat(R, S0, vbase(m, p), 0x144) & 0xff) !== 0) {
        m.w32(u32(E - 4), m.u32(k));                       // k's vftable, read back for the call
        const r = u32(at(R, S0, 0x00722130, vbase(m, p)));
        vat(R, S1, k, 4, r);
        continue;
      }
      m.w8(n2, (m.u8(n2) + 1) & 0xff);
      if (u32(x) !== 0 && m.u32(u32(x + 4)) !== 0) {
        if ((vat(R, u32(E - 0x34), p, 0x74, s, GAME_DATE, x, u32(E - 9), 0) & 0xff) === 0) continue;
      }
      const v = i8(m.u8(u32(E - 0xa)));
      if (m.u32(u32(s + 0x20)) === 0 && v < 0x10) continue;
      if (v > i8(at(R, S0, 0x0074f120, s))) continue;
      const g = i8(at(R, S1, 0x006dc5f0, m.u32(u32(E - 8)), p));
      if (g >= 0) m.w8(u32(c + g), (m.u8(u32(c + g)) + 1) & 0xff);
      m.w8(n1, (m.u8(n1) + 1) & 0xff);
    }
    if (u32(at(R, S0, 0x0074d2e0, s)) === 0) return 1;
    const o = u32(at(R, S0, 0x0074d2e0, s));
    if ((vat(R, S0, o, 0x1c) & 0xff) !== 0) return 1;
    if (u32(at(R, S0, 0x0074f520, s)) === 0) return 1;
    throw new Rt.Unported('006dc7b0: the walk over the following sides (0x006dc908)');
  });

  const api = { PORTS: P, SPEC };
  if (node && module.exports) module.exports = api;
  else root.CMGameMatchdayB5 = api;
})(this);
