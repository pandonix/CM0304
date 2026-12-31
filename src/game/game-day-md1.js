// W2-MD1: the MATCH_DAY manager's part of the day advance (docs/game-day.md
// 3): its slot-3 handler 0061bbc0 (one pass of the main loop), 0061bf10
// (the fixtures of the next day, under the slot-4 handler 0061cbe0) and the
// small functions under them, ported from cm0304.exe 4.1.5.
//
// Conventions as in game-matchday-b6.js: a port is fn(R, ecx, ...stack
// arguments); `E` is its entry esp (R.sp when called: the return-address
// slot); callees are entered at the original's esp for the call (`at` /
// `vat` of game-rules-base.js), argument values come from the JS
// parameters (docs/game-heap.md 40). Checked step by step against the
// save-222 day (tools/game-oracle/w2s_steps.js; src/test/game-day-md1.test.js).
// Branches the day does not take are ported from the disassembly and marked
// "untested", or throw Unported with the address. 0061a7e0 (a fixture
// played) belongs to relays MD2 / MA: where these ports reach it, the step
// stops there. Registered through game-load.js's PORTS.
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const B = node ? require('./game-rules-base.js') : root.CMGameRulesBase;
  const Rt = node ? require('./game-rt.js') : root.CMGameRt;
  const { at, vat } = B;

  const u32 = v => v >>> 0;
  const i16 = v => (v << 16) >> 16;

  const P = {};
  const SPEC = {};
  function def(addr, args, ret, fn, extra) {
    P[addr] = fn;
    SPEC[addr] = Object.assign({ args, ret }, extra || {});
  }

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
  // a function-static made once from the registry (009824d0, key byte at
  // `key`), guard bit `bit` of the dword `guard`; the call entered at `sp`
  function once(R, guard, bit, slot, key, sp, stateAt, state) {
    const m = R.m;
    if ((m.u8(guard) & bit) !== 0) return;
    m.w32(guard, m.u32(guard) | bit);
    if (stateAt !== undefined) m.w32(stateAt, state);
    m.w32(slot, u32(at(R, sp, REGISTRY, null, m.u8(key))));
    if (stateAt !== undefined) m.w32(stateAt, 0xffffffff);
  }

  const REGISTRY = 0x009824d0;
  // _ftol (00a40030): truncation toward zero, low dword
  const ftol = x => u32(Math.trunc(x));
  const GAME_DATE = 0x00d54f98;
  const PLAY = 0x0061a7e0;           // MD2: a fixture played

  // ---------------------------------------------------------------------
  // leaves
  // ---------------------------------------------------------------------

  // 00977650 (cdecl; dst, src, n): the low bytes of n UTF-16 units at src
  // into the narrow dst (forward when dst <= src, else from the end).
  // eax: n (0 when n <= 0) forward, -1 backward.
  def(0x00977650, 3, 'u32', (R, _, dst, src, n) => {
    const m = R.m;
    B.saveReg(R, u32(R.sp - 4), 'esi');
    B.saveReg(R, u32(R.sp - 8), 'edi');
    n |= 0;
    if (u32(dst) <= u32(src)) {
      let i = 0;
      for (; i < n; i++) m.w8(u32(dst + i), m.u8(u32(src + 2 * i)));
      return u32(i);
    }
    for (let i = n - 1; i >= 0; i--) m.w8(u32(dst + i), m.u8(u32(src + 2 * i)));             // untested
    return 0xffffffff;
  });
  // 0097a610 (text; pos, dst, n): up to n units of the text from pos (none
  // when pos is past its u16 length at [+4]+4) into the narrow dst
  // (00977650); eax = the count
  def(0x0097a610, 3, 'u32', (R, t, pos, dst, n) => {
    const m = R.m;
    const E = R.sp;
    const d = m.u32(u32(t + 4));
    const len = m.u16(u32(d + 4));
    if (u32(pos) > len) return 0;                                                             // untested
    B.saveReg(R, u32(E - 4), 'esi');
    let c = len - u32(pos);
    if (c > (n | 0)) c = n | 0;
    at(R, u32(E - 0x14), 0x00977650, null, dst, u32(m.u32(u32(d + 8)) + 2 * u32(pos)), u32(c));
    return u32(c);
  });
  // ---------------------------------------------------------------------
  // the callees of 00609ae0 (game-matchday-b4a.js) past its first test
  // ---------------------------------------------------------------------

  // the secondary base of an object with a virtual base: this + 4 plus the
  // offset at [[this + 4] + 4] (read again at each use, as the original)
  const vbase = (m, p) => u32(p + 4 + (m.u32(u32(m.u32(u32(p + 4)) + 4)) | 0));
  const VB = (R, sp, p, slot, ...a) => vat(R, sp, vbase(R.m, p), slot, ...a);

  // 00769020 (ACTUAL_PLAYER): when vf +0x20 is set, the signed count byte
  // +0xc of the list +0x2c (00522880); else 0
  def(0x00769020, 0, 'u32', (R, t) => {
    const E = R.sp;
    B.saveReg(R, u32(E - 4), 'esi');
    if ((vat(R, u32(E - 8), t, 0x20) & 0xff) === 0) return 0;
    return u32((at(R, u32(E - 8), 0x00522880, R.m.u32(u32(t + 0x2c))) << 24) >> 24);
  });
  // 00769370 (ACTUAL_PLAYER vf8): 1 when +0x2c is set and its 00522880
  // byte is set, else 0
  def(0x00769370, 0, 'u32', (R, t) => {
    const p = R.m.u32(u32(t + 0x2c));
    if (p === 0) return 0;
    return (at(R, u32(R.sp - 4), 0x00522880, p) & 0xff) !== 0 ? 1 : 0;
  });
  // 0076d5c0 (ACTUAL_PLAYER vf71, +0x11c): its vf +0x18 (0x3f)
  def(0x0076d5c0, 0, 'u32', (R, t) => { R.m.w32(u32(R.sp - 8), 0x0076d5c7); return vat(R, u32(R.sp - 8), t, 0x18, 0x3f); });
  // 00522880: the byte +0xc (al)
  def(0x00522880, 0, 'u8', (R, t) => R.m.u8(u32(t + 0xc)));
  // 007690e0 (ACTUAL_PLAYER; i): item i of the list +0x2c (a tail jump to
  // 00797330), or 0 without the list
  def(0x007690e0, 1, 'u32', (R, t, i) => {
    const l = R.m.u32(u32(t + 0x2c));
    return l !== 0 ? R.call(0x00797330, l, i) : 0;
  });
  // 0076aa30 / 0076aa60 (ACTUAL_PLAYER; v): the i16 +8 / +0xa set to v
  // clamped to 1 .. 10000
  const clampSet = off => (R, t, v) => {
    const x = i16(v);
    R.m.w16(u32(t + off), x < 1 ? 1 : x > 0x2710 ? 0x2710 : x);
  };
  def(0x0076aa30, 1, null, clampSet(8));
  def(0x0076aa60, 1, null, clampSet(0xa));
  // 0076a460 (ACTUAL_PLAYER; v): the i16 +0xc plus v, clamped to -1500 .. 1500
  def(0x0076a460, 1, null, (R, t, v) => {
    const x = i16(R.m.u16(u32(t + 0xc)) + v);
    R.m.w16(u32(t + 0xc), x < -0x5dc ? -0x5dc : x > 0x5dc ? 0x5dc : x);
  });
  // 007852f0 (b): u16 +0x26 = 0, byte +0x28 = b
  def(0x007852f0, 1, null, (R, t, b) => {
    R.m.w16(u32(t + 0x26), 0);
    R.m.w8(u32(t + 0x28), b & 0xff);
  });
  // 00785300 (v): u16 +0x26 += v; 00785270: this + 8; 00785290: byte +0x24
  def(0x00785300, 1, null, (R, t, v) => R.m.w16(u32(t + 0x26), R.m.u16(u32(t + 0x26)) + v));
  def(0x00785270, 0, 'u32', (R, t) => u32(t + 8));
  def(0x00785290, 0, 'u8', (R, t) => R.m.u8(u32(t + 0x24)));
  // 0078c690: the byte +0xe2, cleared first when its date (+0xde year,
  // +0xdc day) is before the game date
  def(0x0078c690, 0, 'u8', (R, t) => {
    const m = R.m;
    if (m.u8(u32(t + 0xe2)) === 0) return 0;
    const y = m.u16(u32(t + 0xde)), gy = m.u16(0x00d54f9e);
    if (y < gy || (y === gy && i16(m.u16(u32(t + 0xdc))) < i16(m.u16(0x00d54f9c)))) m.w8(u32(t + 0xe2), 0);
    return m.u8(u32(t + 0xe2));
  });
  // 004726f0 (date; other): 0 when the year and the day are the same, else 1
  def(0x004726f0, 1, 'u32', (R, t, o) => {
    const m = R.m;
    return m.u16(u32(t + 6)) === m.u16(u32(o + 6)) && m.u16(u32(t + 4)) === m.u16(u32(o + 4)) ? 0 : 1;
  });
  // 00607e40 (date; other): al 1 when other is after this (year, then the
  // i16 day)
  def(0x00607e40, 1, 'u8', (R, t, o) => {
    const m = R.m;
    const ty = m.u16(u32(t + 6)), oy = m.u16(u32(o + 6));
    if (oy !== ty) return oy > ty ? 1 : 0;
    return i16(m.u16(u32(o + 4))) > i16(m.u16(u32(t + 4))) ? 1 : 0;
  });
  // 004028a0 / 004028d0 (out): out = an SI_SHORT_DATE of the u16 pairs
  // +0x44 / +0x46 and +0x4c / +0x4e (day, year); eax = out
  const dateAt = off => (R, t, out) => {
    const m = R.m;
    m.w32(u32(R.sp - 4), 0);
    m.w32(u32(out), 0x00ab53bc);
    m.w16(u32(out + 4), m.u16(u32(t + off)));
    m.w16(u32(out + 6), m.u16(u32(t + off + 2)));
    return u32(out);
  };
  def(0x004028a0, 1, 'u32', dateAt(0x44));
  def(0x004028d0, 1, 'u32', dateAt(0x4c));
  // 007a7360 / 007a73c0 (out): the contract's start / end date: from the
  // object of vf +0x20 (1) (004028a0 / 004028d0), or without one a date
  // in the game year (009773e0: day 1, month 6) / the next year (day 0x15,
  // month 5). eax = out. Frame: a dword local at E-4, esi saved.
  const contractDate = (from, d, mo, dy, ra) => (R, t, out) => {
    const m = R.m;
    const E = R.sp;
    B.saveReg(R, u32(E - 8), 'esi');
    m.w32(u32(E - 0xc), 1);
    m.w32(u32(E - 4), 0);
    const c = u32(vat(R, u32(E - 0x10), t, 0x20, 1));
    if (c !== 0) {
      at(R, u32(E - 0x10), from, c, out);
      m.w32(u32(E - 0x10), ra);
      return u32(out);
    }
    m.w16(u32(E - 4), m.u16(0x00d54f9e));                                                   // untested
    m.w32(u32(out), 0x00ab53bc);
    at(R, u32(E - 0x1c), 0x009773e0, out, d, mo, u32(m.u32(u32(E - 4)) + dy), 0);
    return u32(out);
  };
  def(0x007a7360, 1, 'u32', contractDate(0x004028a0, 1, 6, 0, 0x007a7381));
  def(0x007a73c0, 1, 'u32', contractDate(0x004028d0, 0x15, 5, 1, 0x007a73e1));

  // 007d71c0 (FIXTURES; from, to, a, b, comp, flag): the first fixture from
  // the date `from` (a DATE local, 009957d0) up to `to` between club a and
  // club b (b 0: any opponent), in comp when it is not 0, skipping those
  // whose vf 0 is set when flag is set. Each day is looked up per period
  // (007d7150): the first period, then the periods 007d6480 gives for a
  // (the byte list at E-0x70: its first entry is looked up twice, as the
  // original); the day then moves on (00995c20). 0 when none. A local
  // FIXTURE at E-0xd4 is made (007b24f0) and not destroyed (as the
  // original). With both comp and b set the first period comes from the
  // fixture rules (not reached: Unported). Frame: the SEH record, locals
  // E-0xf8 .., ebx, esi, ebp, edi saved (body esp E-0x108).
  def(0x007d71c0, 6, 'u32', (R, t, from, to, a, b, comp, flag) => {
    const m = R.m;
    const E = R.sp;
    const done = seh(R, E, 0x00a7b456);
    B.saveReg(R, u32(E - 0xfc), 'ebx');
    B.saveReg(R, u32(E - 0x100), 'esi');
    at(R, u32(E - 0x104), 0x007b24f0, u32(E - 0xd4));
    m.w32(u32(E - 0xe4), t);
    m.w32(u32(E - 4), 0);
    const D = u32(E - 0xf0);
    m.w16(u32(D + 6), 0x76c);
    m.w16(u32(D + 4), 0);
    m.w32(D, 0x00add61c);
    m.w8(u32(D + 8), 0);
    m.w8(u32(E - 4), 1);
    m.w8(u32(E - 0xf5), 0);
    m.w32(u32(E - 0xc4), a);
    m.w32(u32(E - 0xbc), b);
    m.w32(u32(E - 0xd0), comp);
    const fin = v => { done(); return u32(v); };
    if (u32(comp) !== 0 && u32(b) !== 0) throw new Rt.Unported('007d71c0: comp and b both set (0x007d7242)');
    const n = at(R, u32(E - 0x114), 0x007d6480, t, u32(E - 0x70), a, 0, 0) & 0xff;
    m.w8(u32(E - 0xf5), n);
    if (n === 0) return fin(0);                                                               // untested
    m.w8(u32(E - 0xf4), m.u8(u32(E - 0x70)));
    at(R, u32(E - 0x108), 0x009957d0, D, from);
    B.saveReg(R, u32(E - 0x104), 'ebp');
    B.saveReg(R, u32(E - 0x108), 'edi');
    let di = R.regs ? R.regs.edi : undefined;
    for (;;) {
      const y = m.u16(u32(D + 6)), d = i16(m.u16(u32(D + 4)));
      const ty = m.u16(u32(to + 6));
      if (y > ty || (y === ty && d > i16(m.u16(u32(to + 4))))) return fin(0);
      m.w8(u32(E - 0xf6), 0);
      let si = to;
      for (;;) {
        // what the calls push: a round's entry has the bytes later
        m.w32(u32(E - 0x118), si); if (di !== undefined) m.w32(u32(E - 0x11c), di);
        const l = di = u32(at(R, u32(E - 0x114), 0x007d7150, m.u32(u32(E - 0xe4)), D, m.u32(u32(E - 0xf4))));
        if (l !== 0) {
          for (let k = 0; i16(k) < i16(m.u16(u32(l + 8))); k = (k + 1) & 0xffff) {
            m.w32(u32(E - 0x110), 0x007d7319);
            const f = si = u32(vat(R, u32(E - 0x110), l, 0x24, k));
            if ((flag & 0xff) !== 0 && (vat(R, u32(E - 0x10c), f, 0) & 0xff) !== 0) continue;  // untested
            if (u32(comp) !== 0 && m.u32(u32(f + 4)) !== u32(comp)) continue;
            const home = m.u32(u32(f + 0x10)), away = m.u32(u32(f + 0x18));
            if (home === u32(a) && (u32(b) === 0 || away === u32(b))) return fin(f);
            if (away === u32(a) && (u32(b) === 0 || home === u32(b))) return fin(f);
          }
        }
        const cnt = (m.u8(u32(E - 0xf5)) << 24) >> 24;
        const i = (m.u8(u32(E - 0xf6)) << 24) >> 24;
        if (cnt === 0 || i >= cnt) break;
        m.w8(u32(E - 0xf4), m.u8(u32(E - 0x70 + i)));
        m.w8(u32(E - 0xf6), i + 1);
      }
      m.w32(u32(E - 0x118), 0xffffffff); m.w32(u32(E - 0x11c), 0x00a8ba00);   // 00995c20's way in: a round's entry has the bytes later
      const r = u32(at(R, u32(E - 0x114), 0x00995c20, D, u32(E - 0xe0), 1));
      m.w16(u32(D + 6), m.u16(u32(r + 6)));
      m.w16(u32(D + 4), m.u16(u32(r + 4)));
      m.w8(u32(D + 8), m.u8(u32(r + 8)));
      m.w32(u32(E - 0xe0), 0x00ab53bc);
    }
  });

  // 006096f0 (ACTUAL_PLAYER): whether the player is in a contract's
  // run-in (al). Frame aligned to 8 below the saved ebp (A); the SEH
  // record A-0xc .. A-4; five SI_SHORT_DATE locals (1900, 0) at B+0x20,
  // +0x28, +0x30, +0x38, +0x40 (B = A-0x58, the body esp); a flag byte at
  // B+0x17. Through the virtual base: vf +0x84 (0078c690 and 00435020 set
  // the flag), vf +0x98 (the contract: 007a7360 / 007a73c0 give its first
  // and last dates; the last one's year minus 1), vf +0x90.
  def(0x006096f0, 0, 'u8', (R, t) => {
    const m = R.m;
    const E = R.sp;
    B.saveReg(R, u32(E - 4), 'ebp');
    const A = u32((E - 4) & ~7);
    const done = seh(R, A, 0x00a67170);
    const Bs = u32(A - 0x58);
    B.saveReg(R, u32(A - 0x4c), 'ebx');
    m.w32(u32(A - 0x50), u32(E - 4));
    B.saveReg(R, u32(A - 0x54), 'esi');
    B.saveReg(R, u32(A - 0x58), 'edi');
    const C0 = u32(Bs - 4), C1 = u32(Bs - 8);
    const L = k => u32(Bs + k);
    const D1 = L(0x20), D2 = L(0x28), D3 = L(0x30), D4 = L(0x38), D5 = L(0x40);
    m.w8(L(0x17), 0);
    for (const d of [D1, D5, D3, D2, D4]) {
      m.w32(d, 0x00ab53bc);
      m.w16(u32(d + 6), 0x76c);
      m.w16(u32(d + 4), 0);
    }
    m.w32(u32(A - 4), 0);
    m.w8(u32(A - 4), 4);
    // esi is the player from here, ebx 0
    const held = R.regs, rg = Object.assign({}, held, { esi: u32(t), ebx: 0, ebp: u32(E - 4) });
    if (held) R.regs = rg;
    const fin = al => { R.regs = held; done(); return al; };
    if (u32(VB(R, C0, t, 0x84)) !== 0 && (at(R, C0, 0x0078c690, u32(VB(R, C0, t, 0x84))) & 0xff) !== 0 &&
      (at(R, C1, 0x00435020, GAME_DATE, 0x00d54fa4) & 0xff) !== 0) m.w8(L(0x17), 1);
    const tail = () => {
      const his = u32(VB(R, C0, t, 0x90));
      m.w32(C0, 0x00609aa7);
      if (his !== 0 || m.u8(L(0x17)) !== 0) return fin(1);
      return fin(0);                                                                          // untested
    };
    if (m.u16(0x00d54f9e) < 0x7d3) return fin(1);                                             // untested
    if (u32(VB(R, C0, t, 0x98)) === 0) return tail();                                         // untested
    const y = u32(VB(R, C0, t, 0x98));
    if (((m.u8(u32(y + 0x60)) << 24) >> 24) <= 0) return tail();                              // untested
    if (u32(vat(R, C1, u32(y + 0x58), 0x24, 0)) === 0) return tail();                         // untested
    if (m.u8(L(0x17)) !== 0) return tail();                                                   // untested
    // the contract's dates: vf +0x98 takes no argument and leaves the
    // pushed out pointer for 007a7360 / 007a73c0
    const out = L(0x18);
    m.w32(C0, out);
    let r = u32(at(R, C1, 0x007a7360, u32(VB(R, C1, t, 0x98)), out));
    m.w16(u32(D1 + 6), m.u16(u32(r + 6)));
    m.w16(u32(D1 + 4), m.u16(u32(r + 4)));
    m.w32(C0, out);
    r = u32(at(R, C1, 0x007a73c0, u32(VB(R, C1, t, 0x98)), out));
    m.w16(u32(D3 + 6), m.u16(u32(r + 6)) - 1);
    m.w16(u32(D3 + 4), m.u16(u32(r + 4)));
    const y3 = u32(VB(R, C0, t, 0x98));
    const club = ((m.u8(u32(y3 + 0x60)) << 24) >> 24) > 0 ? u32(vat(R, C1, u32(y3 + 0x58), 0x24, 0)) : 0;
    const c88 = m.u32(u32(club + 0x88));
    rg.ebp = club; rg.edi = c88;
    if ((at(R, C1, 0x00607e40, GAME_DATE, D1) & 0xff) !== 0 && c88 !== 0 &&
      (vat(R, C1, c88, 0x1c, 1) & 0xff) !== 0) {
      vat(R, u32(Bs - 0xc), c88, 0xe8, D2, 0xffffffff);
      const gy = m.u16(0x00d54f9e);
      if (m.u16(u32(D2 + 6)) < gy) {
        m.w16(u32(D2 + 4), 1);
        m.w16(u32(D2 + 6), gy);
      }
      if ((at(R, C1, 0x00461390, D2, D1) & 0xff) !== 0) {
        const g = u32(at(R, C1, REGISTRY, null, m.u8(0x00d0d30c)));
        const fx = u32(at(R, C0, 0x007ce5c0, m.u32(u32(g + 8))));
        const f = u32(at(R, u32(Bs - 0x1c), 0x007d71c0, fx, D2, D1, club, 0, c88, 0));
        let di, bp;
        if (f !== 0) {
          di = m.u16(u32(f + 0x2a)); m.w16(u32(D2 + 6), di); bp = m.u16(u32(f + 0x28));
        } else {
          const q = u32(at(R, C1, 0x009761a0, D2, 0x1c));
          di = m.u16(u32(q + 6)); m.w16(u32(D2 + 6), di); bp = m.u16(u32(q + 4));
        }
        rg.edi = u32((rg.edi & 0xffff0000) | di); rg.ebp = u32((club & 0xffff0000) | bp);
        m.w16(u32(D2 + 4), bp);
        if ((at(R, C1, 0x00461390, D2, D1) & 0xff) !== 0) {
          m.w16(u32(D1 + 6), di);
          m.w16(u32(D1 + 4), bp);
        }
      }
    }
    const gd = i16(m.u16(0x00d54f9c)), gy = m.u16(0x00d54f9e);
    const inRun = gd > i16(m.u16(u32(D3 + 4))) && gd < i16(m.u16(u32(D1 + 4)));
    m.w16(u32(D5 + 6), gy);
    m.w16(u32(D5 + 4), gd);
    if (!inRun) return tail();
    const T = L(0x18);
    m.w32(T, 0x00ab53bc);
    m.w16(u32(T + 4), gd);
    m.w16(u32(T + 6), gy);
    m.w8(u32(A - 4), 5);
    let k = u32(at(R, C1, 0x00975770, D1, T)) | 0;
    m.w8(u32(A - 4), 4);
    rg.esi = u32(k);
    if (k < 0) {                                                                              // untested
      rg.esi = k += 0x16d;
      if ((at(R, C1, 0x00461390, D3, D1) & 0xff) !== 0) m.w16(u32(D3 + 6), m.u16(u32(D3 + 6)) + 1);
      m.w16(u32(D1 + 6), m.u16(u32(D1 + 6)) + 1);
    }
    const v = u32((u32(at(R, C1, 0x00975770, GAME_DATE, D3)) | 0) + k);
    m.w32(L(0x18), v);
    const half = ftol((v | 0) * 0.5);
    const q = u32(at(R, C1, 0x009761a0, D3, u32(half)));
    m.w16(u32(D4 + 6), m.u16(u32(q + 6)));
    m.w16(u32(D4 + 4), m.u16(u32(q + 4)));
    // (00975770 saves the two there: a round's entry has the bytes later)
    m.w32(u32(C1 - 4), rg.esi); if (rg.edi !== undefined) m.w32(u32(C1 - 8), rg.edi);
    return fin((u32(at(R, C1, 0x00975770, GAME_DATE, D4)) | 0) >= 0 ? 1 : 0);
  });

  // 0044bb10 (TEAM_BASE vf1 at +0x12): the text pointer at 00d21e00
  def(0x0044bb10, 0, 'u32', (R) => R.m.u32(0x00d21e00));
  // 00435780 / 00435800 (GAME): the byte +0xe0 / +0x109 (al only)
  def(0x00435780, 0, 'u8', (R, t) => R.m.u8(u32(t + 0xe0)));
  def(0x00435800, 0, 'u8', (R, t) => R.m.u8(u32(t + 0x109)));
  // 006e02b0: the byte +9 (al only)
  def(0x006e02b0, 0, 'u8', (R, t) => R.m.u8(u32(t + 9)));
  // 005abda0: the u16 +8 of the list at +8 (ax; eax's high half is the
  // list pointer's)
  def(0x005abda0, 0, 'u32', (R, t) => {
    const l = R.m.u32(u32(t + 8));
    return u32((l & 0xffff0000) | R.m.u16(u32(l + 8)));
  });
  // 00461420: the vftables of an object (0x00ae4b00 at +0, SI_SHORT_DATE
  // at +0x24 and +0x30); eax = SI_SHORT_DATE's vftable
  def(0x00461420, 0, 'u32', (R, t) => {
    const m = R.m;
    m.w32(u32(t), 0x00ae4b00);
    m.w32(u32(t + 0x30), 0x00ab53bc);
    m.w32(u32(t + 0x24), 0x00ab53bc);
    return 0x00ab53bc;
  });
  // 00435020 (date; other): al 1 when other is before this (year +6, then
  // the i16 day +4, then the signed byte +8)
  def(0x00435020, 1, 'u8', (R, t, o) => {
    const m = R.m;
    const ty = m.u16(u32(t + 6)), oy = m.u16(u32(o + 6));
    if (oy !== ty) return oy < ty ? 1 : 0;
    const td = i16(m.u16(u32(t + 4))), od = i16(m.u16(u32(o + 4)));
    if (od !== td) return od < td ? 1 : 0;
    return ((m.u8(u32(o + 8)) << 24 >> 24) < (m.u8(u32(t + 8)) << 24 >> 24)) ? 1 : 0;
  });
  // 00616c10 (MATCH_DAY): the fixture at index i16 +0x48 of the list +8,
  // or 0 (no list or past its i16 count)
  def(0x00616c10, 0, 'u32', (R, t) => {
    const m = R.m;
    const l = m.u32(u32(t + 8));
    const n = l !== 0 ? i16(m.u16(u32(l + 8))) : 0;
    const i = i16(m.u16(u32(t + 0x48)));
    if (i >= n) return 0;
    return vat(R, u32(R.sp - 8), l, 0x24, i);
  });
  // 00616860 (MATCH_DAY): the static GAME (009824d0, key 00d0d309); when
  // its 006e02b0 is set, a tail jump to 00437c90 (the end report)
  def(0x00616860, 0, 'u32', (R) => {
    const m = R.m;
    const E = R.sp;
    B.saveReg(R, u32(E - 4), 'esi');
    const g = u32(at(R, u32(E - 0xc), REGISTRY, null, m.u8(0x00d0d309)));
    const b = at(R, u32(E - 8), 0x006e02b0, g) & 0xff;
    if (b === 0) return u32((g & 0xffffff00) | b);
    return R.call(0x00437c90, g);
  });

  // 009b0610 (cdecl; procs, kind, mhz): the machine's processors and speed.
  // *procs = 1, *kind = 0, *mhz = 800 (0x320); then GetSystemInfo into
  // E-0x24: *procs = the low byte of its processor count, *kind = 2 for
  // architecture 0, else 3 for architecture 3 and 0 for any other. The registry key that would give the speed is not there
  // (the oracle's RegOpenKeyExA answers 2, as gamevm.py), so *mhz stays.
  // al 1.
  def(0x009b0610, 3, 'u8', (R, _, procs, kind, mhz) => {
    const m = R.m;
    const E = R.sp;
    B.saveReg(R, u32(E - 0x2c), 'ebx');
    B.saveReg(R, u32(E - 0x30), 'esi');
    B.saveReg(R, u32(E - 0x34), 'edi');
    m.w8(u32(procs), 1);
    m.w8(u32(kind), 0);
    const si = u32(E - 0x24);
    m.w32(u32(E - 0x38), si);
    m.w32(u32(mhz), 0x320);
    m.w32(u32(E - 0x3c), 0x009b0639);
    R.env.getSystemInfo(si);
    const arch = m.u16(si);
    m.w8(u32(procs), m.u8(u32(E - 0x10)));
    m.w8(u32(kind), arch === 0 ? 2 : ((arch !== 3 ? 1 : 0) - 1) & 3);
    return 1;
  });
  // 009b08c0: the machine's class 0 .. 4, worked out once (00f8ca66 set,
  // the class at 00f8ca65) from 009b0610 (processors, kind, MHz) and
  // GlobalMemoryStatus (total physical and virtual memory in MB). al only.
  def(0x009b08c0, 0, 'u8', (R) => {
    const m = R.m;
    const E = R.sp;
    if (m.u8(0x00f8ca66) !== 0) return m.u8(0x00f8ca65);
    B.saveReg(R, u32(E - 0x2c), 'esi');
    B.saveReg(R, u32(E - 0x30), 'edi');
    at(R, u32(E - 0x40), 0x009b0610, null, u32(E - 0x26), u32(E - 0x25), u32(E - 0x24));
    const ms = u32(E - 0x20);
    m.w32(u32(E - 0x34), ms);
    m.w32(u32(E - 0x38), 0x009b08f9);
    R.globalMemoryStatus(ms);
    const phys = m.u32(u32(ms + 8)) >>> 20, virt = m.u32(u32(ms + 0x18)) >>> 20;
    const mhz = m.i32(u32(E - 0x24));
    const procs = (m.u8(u32(E - 0x26)) << 24) >> 24;
    let c;
    if (phys > 0x200 && phys + virt >= 0x800 && Math.imul(procs, mhz) > 0xa8c) c = 4;              // untested
    else if ((phys > 0x80 && phys + virt > 0x200 && (mhz > 0x9c4 || procs > 1)) ||
      (phys >= 0x200 && phys + virt >= 0x400 && (mhz > 0x7d0 || procs > 1))) c = 3;                // untested
    else if (phys > 0x60 && phys + virt > 0x100 && mhz > 0x672) c = 2;                               // untested
    else if ((mhz < 0x5aa && phys < 0x80) || mhz < 0x3e8) c = 0;
    else c = 1;                                                                                     // untested
    m.w8(0x00f8ca65, c);
    m.w8(0x00f8ca66, 1);
    return c;
  });

  // 0043b9d0 (GAME; date): the end of a match day. The static list
  // 00d4a488 (009824d0, key 00d0d311) made once. With a date and the
  // byte +9 set: the date +0xf0 = date (+6, +4, +8); when it is not after
  // the game date (00435020 gives 0) it becomes the game date, moved on by
  // 00995d40; then +0xfc = 0, +0x10a = 1. Otherwise +0xfc = +0x10a = 0 and,
  // when the list's i16 +0x54 is positive, 0043ad80 (0, 1). Frame: the SEH
  // record, ebx, esi, edi saved (body esp E-0x18).
  def(0x0043b9d0, 1, 'u32', (R, t, d) => {
    const m = R.m;
    const E = R.sp;
    const done = seh(R, E, 0x00a4327e);
    B.saveReg(R, u32(E - 0x10), 'ebx');
    B.saveReg(R, u32(E - 0x14), 'esi');
    B.saveReg(R, u32(E - 0x18), 'edi');
    once(R, 0x00d4a48c, 1, 0x00d4a488, 0x00d0d311, u32(E - 0x20), u32(E - 4), 0);
    let eax = u32(d);
    if (u32(d) !== 0 && m.u8(u32(t + 9)) !== 0) {
      const o = u32(t + 0xf0);
      m.w16(u32(o + 6), m.u16(u32(d + 6)));
      m.w16(u32(o + 4), m.u16(u32(d + 4)));
      m.w8(u32(o + 8), m.u8(u32(d + 8)));
      const al = at(R, u32(E - 0x20), 0x00435020, o, GAME_DATE) & 0xff;
      eax = u32((d & 0xffffff00) | al);
      if (al === 0) {
        m.w16(u32(o + 6), m.u16(0x00d54f9e));
        m.w16(u32(o + 4), m.u16(0x00d54f9c));
        m.w8(u32(o + 8), m.u8(0x00d54fa0));
        eax = u32(at(R, u32(E - 0x1c), 0x00995d40, o));
      }
      m.w8(u32(t + 0xfc), 0);
      m.w8(u32(t + 0x10a), 1);
      done();
      return eax;
    }
    m.w8(u32(t + 0xfc), 0);
    m.w8(u32(t + 0x10a), 0);
    if (i16(m.u16(u32(m.u32(0x00d4a488) + 0x54))) > 0) {
      eax = u32(at(R, u32(E - 0x20), 0x0043ad80, t, 0, 1));
    }
    done();
    return eax;
  });

  // 00619b20: the number of entries of the list +4 (i16 count +0xc) whose
  // person (the id [entry], -1 for none, through the people table 00d54efc:
  // ids below its +0x14 from the list +0xc, else from the list [+0] when
  // below its +8; 00722090) is set and has byte +0xa2 clear and u16 +0xa0
  // not 0xfffe. ax only (the rest of eax is the caller's ebp: 0 here).
  // Frame: ebx, ebp, edi saved, esi saved in the loop.
  def(0x00619b20, 0, 'u16', (R, t) => {
    const m = R.m;
    const E = R.sp;
    B.saveReg(R, u32(E - 4), 'ebx');
    B.saveReg(R, u32(E - 8), 'ebp');
    B.saveReg(R, u32(E - 0xc), 'edi');
    let n = 0;
    const l = u32(t + 4);
    const person = i => {
      const id = m.i32(u32(vat(R, u32(E - 0x18), l, 0x24, i)));
      let p = 0;
      if (id !== -1) {
        const tb = m.u32(0x00d54efc);
        if (id < m.i32(u32(tb + 0x14))) p = u32(vat(R, u32(E - 0x18), u32(tb + 0xc), 0x24, id));
        else {
          const l0 = m.u32(tb);
          if (id < m.i32(u32(l0 + 8))) p = u32(vat(R, u32(E - 0x18), l0, 0x24, id));            // untested
        }
      }
      return u32(at(R, u32(E - 0x14), 0x00722090, p));
    };
    if (i16(m.u16(u32(t + 0xc))) > 0) {
      B.saveReg(R, u32(E - 0x10), 'esi');
      let i = 0;
      do {
        if (person(i) !== 0) {
          const q = person(i);
          if (m.u8(u32(q + 0xa2)) === 0 && m.u16(u32(q + 0xa0)) !== 0xfffe) n = (n + 1) & 0xffff;
        }
        i = (i + 1) & 0xffff;
      } while (i16(i) < i16(m.u16(u32(t + 0xc))));
    }
    return n;
  });

  // swprintf (the import) for the conversions %hs (a narrow text) and %d
  function swprintf(R, buf, fmt, ...args) {
    const m = R.m;
    const out = [];
    let k = 0;
    for (let p = u32(fmt), c; (c = m.u16(p)); p = u32(p + 2)) {
      if (c !== 0x25) { out.push(c); continue; }
      let d = m.u16(u32(p + 2));
      if (d === 0x68 && m.u16(u32(p + 4)) === 0x73) {
        for (let q = u32(args[k++]), b; (b = m.u8(q)); q = u32(q + 1)) out.push(b);
        p = u32(p + 4);
        continue;
      }
      if (d !== 0x64) throw new Error('swprintf: conversion not modelled at ' + p.toString(16));
      for (const ch of String(args[k++] | 0)) out.push(ch.charCodeAt(0));
      p = u32(p + 2);
    }
    out.forEach((x, i) => m.w16(u32(buf + 2 * i), x));
    m.w16(u32(buf + 2 * out.length), 0);
    return out.length;
  }
  // 00979510 (text; slot, obj, x): the key "<obj's vf +4 (slot)>#<slot>"
  // (format 00c45bd4, swprintf into E-0x64; vf +4 leaves its argument on
  // the stack, so the slot is also the %d), then 00978b90 (obj, 5, key, x).
  // esi, edi saved.
  def(0x00979510, 3, 'u32', (R, t, slot, obj, x) => {
    const m = R.m;
    const E = R.sp;
    B.saveReg(R, u32(E - 0x68), 'esi');
    m.w32(u32(E - 0x6c), u32(t));            // edi: the caller's, this text
    const s = i16(slot);
    m.w32(u32(E - 0x70), u32(s));
    const name = u32(vat(R, u32(E - 0x74), obj, 4, u32(s)));
    const buf = u32(E - 0x64);
    m.w32(u32(E - 0x74), name);
    m.w32(u32(E - 0x78), 0x00c45bd4);
    m.w32(u32(E - 0x7c), buf);
    swprintf(R, buf, 0x00c45bd4, name, s);
    return at(R, u32(E - 0x80), 0x00978b90, t, obj, 5, buf, x);
  });
  // 00986410: a local list object (vftable 00c46e4c; at +4 a list with
  // vftable 00c46e1c, +8 data 0, +0xc / +0x10 i16 0). eax = this.
  def(0x00986410, 0, 'u32', (R, t) => {
    const m = R.m;
    m.w32(t, 0x00c46e4c);
    m.w32(u32(t + 8), 0);
    m.w16(u32(t + 0xc), 0);
    m.w16(u32(t + 0x10), 0);
    m.w32(u32(t + 4), 0x00c46e1c);
    return t;
  });
  // the list destructors 009862a0 -> 00985ec0 -> 00985c70 (each entered at
  // the previous one's esp - 0x1c): set the level's vftable; with data
  // (+4), the vf +0x28 on each of the i16 +8 elements (the slot zeroed),
  // then free the data; +8 (and +0xc but in the last) zeroed. 00985c70
  // ends with a second level (vftable 00c46d4c) of the same. eax: 0.
  function listLevel(R, s, vft, X, last) {
    const m = R.m;
    m.w32(s, vft);
    if (m.u32(u32(s + 4)) !== 0) {
      const n = i16(m.u16(u32(s + 8)));
      for (let i = 0; i < n; i++) {
        vat(R, u32(X - 0x28), s, 0x28, u32(m.u32(u32(s + 4)) + 4 * i));
        m.w32(u32(m.u32(u32(s + 4)) + 4 * i), 0);
      }
      const d = m.u32(u32(s + 4));
      if (d !== 0) { R.free(d); m.w32(u32(s + 4), 0); }
    }
    m.w16(u32(s + 8), 0);
    if (!last) m.w16(u32(s + 0xc), 0);
  }
  def(0x00985c70, 0, 'u32', (R, s) => {
    listLevel(R, s, 0x00c46d8c, R.sp, true);
    listLevel(R, s, 0x00c46d4c, R.sp, true);
    return 0;
  });
  def(0x00985ec0, 0, 'u32', (R, s) => {
    listLevel(R, s, 0x00c46dbc, R.sp, false);
    return at(R, u32(R.sp - 0x1c), 0x00985c70, s);
  });
  def(0x009862a0, 0, 'u32', (R, s) => {
    listLevel(R, s, 0x00c46dec, R.sp, false);
    return at(R, u32(R.sp - 0x1c), 0x00985ec0, s);
  });
  // 00986400: 00986410's destructor: vftable 00c46e4c, then (jmp) 009862a0
  // on +4 at the same esp
  def(0x00986400, 0, 'u32', (R, t) => {
    R.m.w32(t, 0x00c46e4c);
    return at(R, R.sp, 0x009862a0, u32(t + 4));
  });
  // 00979650 (text; slot, obj, kind): nothing without obj; with kind's low
  // byte 0xff, 00979510 (slot, obj, 00eeefe4); else a local 00986410 list
  // at E-0x20 that obj's vf +8 (list, kind) fills: when it answers al = 0,
  // 00979510 (slot, obj, 00eeefe4), else 00979510 (slot, obj, list); then
  // the list's destructor 00986400. The SEH state E-4 is 0 while the list
  // lives.
  def(0x00979650, 3, 'u32', (R, t, slot, obj, kind) => {
    const m = R.m;
    const E = R.sp;
    if (u32(obj) === 0) return 0;                                                             // untested
    const done = seh(R, E, 0x00a88278);
    B.saveReg(R, u32(E - 0x24), 'esi');
    B.saveReg(R, u32(E - 0x28), 'edi');
    B.saveReg(R, u32(E - 0x2c), 'ebx');
    if ((kind & 0xff) !== 0xff) {
      const L = u32(E - 0x20);
      at(R, u32(E - 0x30), 0x00986410, L);
      m.w32(u32(E - 4), 0);
      const ok = vat(R, u32(E - 0x38), obj, 8, L, kind) & 0xff;
      at(R, u32(E - 0x3c), 0x00979510, t, slot, obj, ok !== 0 ? L : 0x00eeefe4);
      m.w32(u32(E - 4), 0xffffffff);
      const eax = u32(at(R, u32(E - 0x30), 0x00986400, L));
      done();
      return eax;
    }
    const eax = u32(at(R, u32(E - 0x3c), 0x00979510, t, slot, obj, 0x00eeefe4));
    done();
    return eax;
  });
  // 007b1be0 (FIXTURE; side, b, c): a side's goals byte (al): with c, the
  // byte +0x6c + 6 side when not 0xff; else with b, +0x6a + 6 side when not
  // 0xff; else +0x68 + 6 side
  def(0x007b1be0, 3, 'u8', (R, t, side, b, c) => {
    const m = R.m;
    const k = Math.imul((side << 24) >> 24, 6);
    if ((c & 0xff) !== 0) {                                                                   // untested
      const v = m.u8(u32(t + 0x6c + k));
      if (v !== 0xff) return v;
    }
    if ((b & 0xff) !== 0) {
      const v = m.u8(u32(t + 0x6a + k));
      if (v !== 0xff) return v;
    }
    return m.u8(u32(t + 0x68 + k));
  });
  // 008c3b80 (MATCH_STATS vf0; flags): the destructor 008c3660, then delete
  // (009740b0) when bit 0 is set; eax = this
  def(0x008c3b80, 1, 'u32', (R, t, flags) => {
    const E = R.sp;
    B.saveReg(R, u32(E - 4), 'esi');
    at(R, u32(E - 8), 0x008c3660, t);
    if ((flags & 1) !== 0) at(R, u32(E - 0xc), 0x009740b0, null, t);
    return u32(t);
  });

  // 00616700 (MATCH_DAY; fixture, i, n): the progress report of the day's
  // matches. The static GAME 00d51834 (009824d0, key 00d0d309) made once;
  // a STRING at E-0x18 (0097ac30, then its vftable set to 00ab53f8). When
  // GAME's byte +9 is set (006e02b0): with a fixture, the text 00bf4734
  // (00977690) with both clubs' names (+0x10, +0x18: the name at +0xc, or
  // 0; 00979650 slots 1, 2) and both sides' goals (007b1be0 (side 0 / 1, 1, 0),
  // 00979560 slots 1, 2 with the format 00eeefe4); then GAME's report
  // 00437d30 (8, the text, i, n: sign-extended). The STRING is destroyed
  // (00401290). Frame: the SEH record, the STRING, esi saved (body esp
  // E-0x1c). eax = 00401290's.
  def(0x00616700, 3, 'u32', (R, t, f, i, n) => {
    const m = R.m;
    const E = R.sp;
    const done = seh(R, E, 0x00a67aa6);
    B.saveReg(R, u32(E - 0x1c), 'esi');
    once(R, 0x00d51838, 1, 0x00d51834, 0x00d0d309, u32(E - 0x24), u32(E - 4), 0);
    const s = u32(E - 0x18);
    at(R, u32(E - 0x20), 0x0097ac30, s);
    m.w32(s, 0x00ab53f8);
    m.w32(u32(E - 4), 1);
    const g = m.u32(0x00d51834);
    if ((at(R, u32(E - 0x20), 0x006e02b0, g) & 0xff) !== 0) {
      if (u32(f) !== 0) {
        at(R, u32(E - 0x28), 0x00977690, s, 0x00bf4734, 0);
        for (const [slot, k] of [[1, 0x10], [2, 0x18]]) {
          const c = m.u32(u32(f + k));
          at(R, u32(E - 0x2c), 0x00979650, s, slot, c !== 0 ? u32(c + 0xc) : 0, 0xffffffff);
        }
        for (const [slot, side] of [[1, 0], [2, 1]]) {
          const v = (at(R, u32(E - 0x2c), 0x007b1be0, f, side, 1, 0) << 24) >> 24;
          at(R, u32(E - 0x2c), 0x00979560, s, slot, u32(v), 0x00eeefe4);
        }
      }
      at(R, u32(E - 0x30), 0x00437d30, g, 8, s, u32(i16(i)), u32(i16(n)));
    }
    m.w32(u32(E - 4), 0xffffffff);
    const eax = u32(at(R, u32(E - 0x20), 0x00401290, s));
    done();
    return eax;
  });

  // ---------------------------------------------------------------------
  // 0061bbc0: MATCH_DAY's slot 3 (one pass of the main loop). Frame: the
  // SEH record E-0xc .. E-4, a dword local at E-0x10 (ecx pushed, then its
  // low byte replaced by 009b08c0's al: the whole dword is passed on to
  // 0061a7e0), ebx, esi, edi saved; body esp E-0x1c. eax is always 0.
  // ---------------------------------------------------------------------
  const GAME = 0x00d518e4, RESULTS = 0x00d518e0;
  def(0x0061bbc0, 0, 'u32', (R, t) => {
    const m = R.m;
    const E = R.sp;
    const done = seh(R, E, 0x00a6816c);
    m.w32(u32(E - 0x10), t);
    B.saveReg(R, u32(E - 0x14), 'ebx');
    B.saveReg(R, u32(E - 0x18), 'esi');
    B.saveReg(R, u32(E - 0x1c), 'edi');
    const C = u32(E - 0x20);            // a call's entry esp with no pushes
    const C1 = u32(E - 0x24);           // ... with one push
    once(R, 0x00d518e8, 1, GAME, 0x00d0d309, C1, u32(E - 4), 0);
    once(R, 0x00d518e8, 2, RESULTS, 0x00d0d321, C1, u32(E - 4), 1);
    m.w8(u32(E - 0x10), at(R, C, 0x009b08c0, null) & 0xff);
    const fin = () => { done(); return 0; };
    if (m.u32(u32(t + 8)) === 0) return fin();
    // the fixture at index u16 +0x48 of the list +8, or 0
    const current = sp => {
      const l = m.u32(u32(t + 8));
      const n = l !== 0 ? i16(m.u16(u32(l + 8))) : 0;
      const i = m.u16(u32(t + 0x48));
      return i16(i) < n ? u32(vat(R, sp, l, 0x24, i)) : 0;
    };
    if ((at(R, C, 0x00435780, m.u32(GAME)) & 0xff) === 0) {
      // no matches being played (GAME +0xe0 clear)
      const busy = m.u8(u32(t + 0x71));
      m.w8(u32(t + 0x78), 0);
      if (busy !== 0 || m.u8(u32(t + 0x70)) === 0) return fin();
      const f = u32(at(R, C, 0x00616c10, t));
      if (f !== 0) {
        const c = m.i32(u32(t + 0x74));
        m.w32(u32(t + 0x74), u32(c + 1));
        if (c % 100 !== 0) return fin();
        if (u32(at(R, u32(E - 0x30), PLAY, t, f, m.u32(u32(E - 0x10)), 1, 1)) === 0) return fin();   // untested
        if ((at(R, C1, 0x005abd40, m.u32(RESULTS), 0) & 0xff) === 0 &&                                // untested
          (at(R, C, 0x00435800, m.u32(GAME)) & 0xff) !== 0) {
          const l = m.u32(u32(t + 8));
          at(R, u32(E - 0x2c), 0x00616700, t, 0, m.u16(u32(t + 0x48)), m.u16(u32(l + 8)));
        }
        m.w16(u32(t + 0x48), m.u16(u32(t + 0x48)) + 1);
        return fin();
      }
      m.w8(u32(t + 0x70), 0);
      at(R, C, 0x00616860, t);
      return fin();
    }
    if (m.u8(u32(t + 0x78)) === 0) {
      m.w8(u32(t + 0x78), 1);
      return fin();
    }
    let ok = 1;
    m.w8(u32(t + 0x71), 0);
    m.w8(u32(t + 0x70), 1);
    if (m.u16(u32(t + 0x68)) !== 0 && (at(R, C, 0x005abda0, m.u32(RESULTS)) & 0xffff) === 0) {
      at(R, C, 0x0061a250, t);
      at(R, u32(E - 0x28), 0x0043ad80, m.u32(GAME), 0, 0);
      return fin();
    }
    // the squads +0x60 (i16 count +0x68): any not yet done (byte +0x1c)
    // whose 00619b20 is not 0 holds the day back
    for (let i = 0; i < i16(m.u16(u32(t + 0x68))); i = i16(i + 1)) {
      const s = u32(vat(R, u32(E - 0x28), u32(t + 0x60), 0x24, i));
      if (m.u8(u32(s + 0x1c)) === 0 && (at(R, C1, 0x00619b20, s) & 0xffff) !== 0) ok = 0;
    }
    if (current(C1) === 0) {
      if (ok === 0) return fin();
      at(R, C, 0x0061acc0, t);
      const l = m.u32(u32(t + 8));
      if (l !== 0) vat(R, C1, l, 0, 1);
      m.w32(u32(t + 8), 0);
      at(R, C, 0x00616860, t);
      const d = u32(t + 0x18);
      at(R, C1, 0x0043b9d0, m.u32(GAME), m.u16(u32(t + 0x1e)) === 0x76c && m.u16(u32(t + 0x1c)) === 0 ? 0 : d);
      return fin();
    }
    if (ok === 0) return fin();
    const c = m.i32(u32(t + 0x74));
    m.w32(u32(t + 0x74), u32(c + 1));
    if (c % 10 !== 0) return fin();
    const f = current(C1);
    m.w16(u32(t + 0x48), m.u16(u32(t + 0x48)) + 1);
    const r = u32(at(R, u32(E - 0x30), PLAY, t, f, m.u32(u32(E - 0x10)), 1, 0));
    if (r === 0) return fin();                                                       // untested
    const l = m.u32(u32(t + 8));
    at(R, u32(E - 0x2c), 0x00616700, t, r, m.u16(u32(t + 0x48)), m.u16(u32(l + 8)));
    return fin();
  });

  // ---------------------------------------------------------------------
  // 0061bf10 (MATCH_DAY): the fixtures from the day after the game date
  // (00995b80) to a DATE (period byte 0x48) of the same day, from the
  // fixture manager (00428120, 007d9b40); each is played (0061a7e0, kind
  // 3), then 0061acc0 and the list deleted (vf 0). Frame: the SEH record,
  // locals E-0x24 .. E-0x10 (the DATE at E-0x24, the next day at E-0x18),
  // ebp, esi saved; body esp E-0x2c.
  // ---------------------------------------------------------------------
  def(0x0061bf10, 0, 'u32', B.keepRegs((R, t) => {
    const m = R.m;
    const E = R.sp;
    const done = seh(R, E, 0x00a68190);
    B.saveReg(R, u32(E - 0x28), 'ebp');
    B.saveReg(R, u32(E - 0x2c), 'esi');
    const g = R.regs = Object.assign({}, R.regs, { ebp: u32(t) });
    const mgr = g.esi = u32(at(R, u32(E - 0x30), 0x00428120, t));
    at(R, u32(E - 0x38), 0x00995b80, GAME_DATE, u32(E - 0x18), 1);
    m.w32(u32(E - 4), 0);
    m.w8(u32(E - 0x10), 0);
    m.w16(u32(E - 0x20), m.u16(u32(E - 0x14)));
    m.w16(u32(E - 0x1e), m.u16(u32(E - 0x12)));
    m.w32(u32(E - 0x24), 0x00add61c);
    m.w8(u32(E - 4), 1);
    m.w8(u32(E - 0x1c), 0x48);
    const l = u32(at(R, u32(E - 0x50), 0x007d9b40, mgr, u32(E - 0x18), u32(E - 0x24), 1, 0, 0, 1,
      0xffffffff, 0xffffffff));
    let eax = l;
    g.esi = l;
    if (l !== 0) {
      B.saveReg(R, u32(E - 0x30), 'edi');
      g.edi = 0;
      for (let i = 0; i < i16(m.u16(u32(l + 8))); i++) {
        g.edi = i;
        const f = u32(vat(R, u32(E - 0x38), l, 0x24, i));
        at(R, u32(E - 0x44), PLAY, t, f, 3, 0, 0);
      }
      at(R, u32(E - 0x34), 0x0061acc0, t);
      eax = u32(vat(R, u32(E - 0x38), l, 0, 1));
    }
    done();
    return eax;
  }));

  const api = { PORTS: P, SPEC };
  if (node && module.exports) module.exports = api;
  else root.CMGameDayMd1 = api;
})(this);
