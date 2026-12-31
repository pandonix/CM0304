// W2-MOR: what the daily morale message 00648940 (game-day-h1.js) calls,
// ported from cm0304.exe 4.1.5 by its disassembly (docs/game-day.md 43).
//
//   00639580  a slice of the people: who loses heart in training, the
//             state 00633cf0 (the byte +0x85 of a player)
//   00644440  a slice of the clubs: what the league position makes of the
//             players' contracts (the club's byte +0x110)
//   007630c0, 00764ef0, 0052c560  a contract's 64 mood bits (+0x28, +0x2c)
//             and its mood (+0x30, -100..100)
//
// Conventions as in game-day-shn.js: a port is fn(R, ecx, ...stack
// arguments); E is its entry esp; callees are entered at the original's
// esp for the call with the callee-saved registers the original holds then
// (frame() keeps them in g). eax is followed in full in the functions
// whose callers read it; those marked "al" return the byte their callers
// test. x87 runs at 53-bit precision (JS doubles); _ftol (00a40030) is
// inline. Branches the recorded steps do not take are marked "untested"
// (h(...) labels: the block's address).
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const B = node ? require('./game-rules-base.js') : root.CMGameRulesBase;
  const { at, vat, withRegs } = B;

  const u32 = v => v >>> 0;
  const i32 = v => v | 0;
  const i16 = v => (v << 16) >> 16;
  const i8 = v => (v << 24) >> 24;
  const lo = (r, b) => u32((r & ~0xff) | (b & 0xff));
  const lo16 = (r, w) => u32((r & ~0xffff) | (w & 0xffff));

  const P = {};
  const SPEC = {};
  function def(addr, args, ret, fn, extra) {
    P[addr] = fn;
    SPEC[addr] = Object.assign({ args, ret }, extra || {});
  }

  const TODAY = 0x00d54f98;             // the date object; its words day, year at +4, +6
  const DAY = 0x00d54f9c;
  const RNG = 0x00982790, RNG_OBJ = 0x00eee510;   // random_below
  const REG = 0x009824d0;               // an object registered under a key byte
  const TEB = 0x0efe0000;
  const DATE_VT = 0x00ab53bc;

  // the branches taken (labels; read by src/test/game-day-mor.test.js)
  const HIT = new Set();
  const h = k => { HIT.add(k); };

  const hx = a => u32(a).toString(16).padStart(8, '0');
  function stop(a, why) { throw new Error('0x' + hx(a) + ' not ported (' + why + ')'); }

  // the virtual base of x at the k-th entry of its table: x + 4 + [[x+4] + k]
  const vb = (m, x, k = 4) => u32(x + 4 + m.u32(u32(m.u32(u32(x + 4)) + k)));

  const dv = new DataView(new ArrayBuffer(8));
  function f64(m, a) {
    dv.setUint32(0, m.u32(u32(a)), true);
    dv.setUint32(4, m.u32(u32(a + 4)), true);
    return dv.getFloat64(0, true);
  }
  function w64(m, a, x) {
    dv.setFloat64(0, x, true);
    m.w32(u32(a), dv.getUint32(0, true));
    m.w32(u32(a + 4), dv.getUint32(4, true));
  }
  function wf32(m, a, x) {
    dv.setFloat32(0, x, true);
    m.w32(u32(a), dv.getUint32(0, true));
  }
  function f32(m, a) {
    dv.setUint32(0, m.u32(a), true);
    return dv.getFloat32(0, true);
  }
  // _ftol (00a40030): toward zero, the low dword of the 64-bit integer
  function ftol(x) {
    if (!Number.isFinite(x) || Math.abs(x) >= 9223372036854775808) return 0;
    const t = Math.trunc(x);
    if (Math.abs(t) < 2147483648) return i32(t);
    return i32(Number(BigInt.asUintN(32, BigInt(t))));
  }

  // a frame: g holds the registers as the original does at each call
  function frame(R, base) {
    const m = R.m, E = base === undefined ? R.sp : base, g = Object.assign({}, R.regs);
    const F = {
      R, m, E, g,
      // saves a register at E-o
      sv(o, r) { const v = g[r]; if (v !== undefined && v !== null) m.w32(u32(E - o), v); },
      // a call entered with esp E-o
      c(o, addr, ecx, ...a) { return g.eax = u32(withRegs(R, g, () => at(R, u32(E - o), addr, ecx, ...a))); },
      // a virtual call on obj, and one on x's first virtual base (its low byte, signed)
      v(o, obj, slot, ...a) { return g.eax = u32(withRegs(R, g, () => vat(R, u32(E - o), u32(obj), slot, ...a))); },
      b(o, x, slot, ...a) { return i8(F.v(o, vb(m, x), slot, ...a)); },
      rnd(o, n) { return i32(F.c(o, RNG, RNG_OBJ, u32(n))); },
    };
    return F;
  }
  // the SEH frame: -1 at E-4, the handler at E-8, the old head at E-0xc
  function seh(R, E, handler) {
    const m = R.m;
    m.w32(u32(E - 4), 0xffffffff);
    m.w32(u32(E - 8), handler);
    if (!m.segments.some(s => s.base === TEB)) return () => {};
    m.w32(u32(E - 0xc), m.u32(TEB));
    m.w32(TEB, u32(E - 0xc));
    return () => m.w32(TEB, m.u32(u32(E - 0xc)));
  }

  // 007c97a0 (a season's record, a figure, which competitions, a default):
  // the figures below 0x1c (the word kind of the competition's record, by
  // 007c7d50) and 0x1d (the matches played) are done here for one record:
  // the port in game-day-val.js stops on them
  function figure(R, sp, rec, kind, which, dlo, dhi) {
    const m = R.m;
    if ((kind >= 0x1c && kind !== 0x1d) || which >= 6) return at(R, sp, 0x007c97a0, rec, kind, which, dlo, dhi);
    const e = m.u32(u32(u32(rec) + 4 * which + 0xc));
    if (e === 0) return 0;
    return kind === 0x1d ? m.i16(u32(e + 4)) + m.i16(u32(e + 6)) : m.i16(u32(e + 4 + 2 * kind));
  }

  // ---- a contract's mood -----------------------------------------------------

  // 007630c0 (thiscall on a contract; low and high dword; ret 8): the mood
  // bits cleared
  def(0x007630c0, 2, 'u32', (R, t, a, b) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    if (R.regs && R.regs.esi !== undefined && R.regs.esi !== null) m.w32(u32(E - 4), R.regs.esi);
    const y = u32(m.u32(u32(t + 0x2c)) & ~b);
    m.w32(u32(t + 0x28), m.u32(u32(t + 0x28)) & ~a);
    m.w32(u32(t + 0x2c), y);
    return y;
  });

  // 007630f0 (thiscall on a contract; low, high; ret 8; al): may the bit be
  // set, given those set already; some clear the ones they replace. The
  // first argument's slot is reused.
  def(0x007630f0, 2, 'u8', (R, t, a, b) => {
    const F = frame(R), { m, E } = F;
    t = u32(t);
    F.sv(4, 'esi');
    const l = m.u32(u32(t + 0x28)), y = m.u32(u32(t + 0x2c));
    if (b & 0x60) { h('30f0:60'); m.w32(u32(E + 4), l); return (y & 7) ? 0 : 1; }
    if (b & 0x10) { h('3170'); m.w32(u32(t + 0x2c), y & ~7); return 1; }     // untested
    if (b & 5) {
      h('31c8');
      m.w32(u32(E + 4), l);
      if (y & 0x10) return 0;
      if (y & (b & 4 ? 1 : 4)) return 0;
      if (y & 2) F.c(0x10, 0x007630c0, t, 0, 2);
      return 1;
    }
    if (b & 2) { h('324c'); return (y & 0x10) ? 0 : 1; }
    if (a & 0x280) {
      h('3274');
      if (l & 2) F.c(0x10, 0x007630c0, t, 2, 0);
      return 1;
    }
    return (a & 2) && (l & 0x80) ? 0 : 1;
  });

  // 007632c0 (two dwords; ret 8): the weight of the first of the mood bits,
  // low dword first; 0x6f for none. al set over the dword last masked.
  const W_LO = [0xf, 0xf, 0x1e, 0x1e, 0x19, 0x14, 0xa, 0x14, 0xf, 0x14, 0xa, 0x19, 0x14, 0x28, 0xf, 0xf,
    0x19, 0xf, 0x14, 0x14, 0xf, 0xa, 0xa, 0xf, 0xf, 0xa, 0xf, 0x14, 0xa, 0xf, 0x14, 0xa];
  const W_HI = [[0, 0x14], [1, 0x14], [2, 0x14], [3, 0xa], [4, 0xf], [5, 0x14], [6, 0xa], [7, 0xf], [19, 0x14], [8, 0x14],
    [9, 0x19], [10, 0x19], [11, 0x19], [12, 0x19], [13, 0x19], [14, 0x19], [15, 0x19]];
  def(0x007632c0, 2, 'u32', (R, _, a, b) => {
    a = u32(a); b = u32(b);
    for (let i = 0; i < 31; i++) if ((a >>> i) & 1) return lo(a, W_LO[i]);
    if (a >>> 31) return lo(0x80000000, W_LO[31]);
    for (const [i, w] of W_HI) if ((b >>> i) & 1) return lo(b, w);
    return b & 0x10000 ? 0x10019 : 0x6f;
  });

  // the mood bits as 00762950 counts them and 00762c60 takes them, in
  // order: the low dword's, then the high one's 0..7, 0x13, 8..0x10
  const HI = [0, 1, 2, 3, 4, 5, 6, 7, 19, 8, 9, 10, 11, 12, 13, 14, 15, 16];
  function countBits(a, b) {
    let n = 0;
    for (let i = 0; i < 32; i++) n += (a >>> i) & 1;
    for (const i of HI) n += (b >>> i) & 1;
    return n;
  }
  function firstBit(a, b) {
    for (let i = 0; i < 32; i++) if ((a >>> i) & 1) return [u32(1 << i), 0];
    for (const i of HI) if ((b >>> i) & 1) return [0, u32(1 << i)];
    return [0, 0];
  }

  // 0052c560 (thiscall on a contract; a byte; ret 4): added to the mood
  // +0x30, kept in -100..100
  def(0x0052c560, 1, 'u32', (R, t, n) => {
    const m = R.m, a = u32(u32(t) + 0x30);
    // movsx ax / movsx dx keep the upper halves of eax and edx; the add is
    // on the whole registers, so eax's upper half carries both (and the
    // carry out of the low half)
    const hi = r => (R.regs && R.regs[r] ? R.regs[r] : 0) & 0xffff0000;
    const sum = u32((hi('eax') | (i8(n) & 0xffff)) + (hi('edx') | (m.i8(a) & 0xffff)));
    const s = i16(sum & 0xffff);
    if (s < -0x64) { h('c57a'); m.w8(a, -0x64); return u32(-0x64); }          // untested
    if (s > 0x64) { h('c584'); m.w8(a, 0x64); return 0x64; }
    m.w8(a, s);
    return sum;
  });

  // 00764ef0 (thiscall on a contract; low, high; ret 8): the mood bit set
  // when 007630f0 allows it, its weight taken off the mood
  def(0x00764ef0, 2, 'u32', (R, t, a, b) => {
    const F = frame(R), { m, g } = F;
    t = u32(t); a = u32(a); b = u32(b);
    F.sv(4, 'ebx'); F.sv(8, 'esi'); F.sv(0xc, 'edi');
    m.w32(u32(F.E - 0x10), b); m.w32(u32(F.E - 0x14), a);
    g.ebx = a; g.edi = b; g.esi = t;
    if ((F.c(0x18, 0x007630f0, t, a, b) & 0xff) === 0) { h('4f49'); return g.eax; }
    const w = F.c(0x18, 0x007632c0, t, a, b);
    let s = i8(-w) + m.i8(u32(t + 0x30));
    if (s < -0x64) { h('4f24'); s = -0x64; }
    else if (s > 0x64) { h('4f31'); s = 0x64; }                    // never: the weight is above 0
    m.w8(u32(t + 0x30), s);
    m.w32(u32(t + 0x28), m.u32(u32(t + 0x28)) | a);
    const y = u32(m.u32(u32(t + 0x2c)) | b);
    m.w32(u32(t + 0x2c), y);
    return y;
  });

  // ---- 00639580 --------------------------------------------------------------

  // 0062f820 (thiscall; the day's dword, a person; ret 8; al): is today one
  // of the person's three days in the year (its id +8 mod 0x16d, 0x78 apart)
  def(0x0062f820, 2, 'u8', (R, t, day, p) => {
    const F = frame(R), { m } = F;
    F.sv(4, 'esi'); F.sv(8, 'edi');
    const a = i16(m.i32(u32(u32(p) + 8)) % 0x16d);
    const b = i16((a + 0x78) % 0x16d), c = i16((b + 0x78) % 0x16d);
    const d = i16(day);
    return d === a || d === b || d === c ? 1 : 0;
  });

  // 0075efe0 (thiscall on a player): its byte +0x78 one up, 10 at most
  def(0x0075efe0, 0, 'u32', (R, t) => {
    const m = R.m, a = u32(u32(t) + 0x78);
    let v = m.u8(a);
    if (i8(v) < 0xa) { v = (v + 1) & 0xff; m.w8(a, v); }
    return lo(R.regs && R.regs.eax ? R.regs.eax : 0, v);
  });

  // 009dd8c0 (thiscall on a list of pointers +4, count +8; an element, a
  // comparator; ret 8): where the element goes, by bisection. The element's
  // slot is what the comparator gets the address of.
  def(0x009dd8c0, 2, 'u32', (R, t, el, cmp) => {
    const F = frame(R), { m, E, g } = F;
    t = u32(t);
    F.sv(4, 'ebx'); F.sv(8, 'ebp'); F.sv(0xc, 'esi'); F.sv(0x10, 'edi');
    let a = 0, z = i32(m.i32(u32(t + 8)) - 1);
    g.ebp = t;
    while (a <= z) {
      const k = i32(z + a) / 2 | 0;
      g.ebx = u32(a); g.edi = u32(z); g.esi = u32(k);
      const r = i32(F.c(0x1c, cmp, null, u32(m.u32(u32(t + 4)) + 4 * k), u32(E + 4)));
      if (r === 0) { h('d90c'); return u32(k); }
      if (r < 0) a = k + 1; else z = k - 1;
    }
    return u32(a);
  });

  // 00785800 (thiscall on a list; a person, a club, a byte, a flag; ret
  // 0x10): a new entry { person, club, byte (10 at most) } unless it is the
  // first club of the person's own nation; put in order with the flag
  def(0x00785800, 4, 'u32', (R, t, p, club, n, sorted) => {
    const F = frame(R), { m, g } = F;
    t = u32(t); p = u32(p); club = u32(club);
    F.sv(4, 'ebp'); F.sv(8, 'edi');
    g.edi = p; g.ebp = t;
    if (F.v(0xc, p, 0x60) === 0) { h('5898'); return 0; }          // untested
    const nat = F.v(0xc, p, 0x60);
    const own = m.u8(u32(nat + 0x9c)) ? F.v(0x10, u32(nat + 0x94), 0x24, 0) : (g.eax = 0);
    F.sv(0xc, 'ebx');
    g.ebx = club;
    if (own === club) { h('5897'); return own; }
    F.sv(0x10, 'esi');
    const e = g.esi = F.c(0x18, 0x009740c0, null, 0xc);
    m.w32(e, p); m.w32(u32(e + 4), club);
    m.w8(u32(e + 8), i8(n) <= 0xa ? n : 0xa);
    if ((sorted & 0xff) === 0) { h('588f'); return F.v(0x18, t, 4, e); }     // untested
    const i = F.c(0x1c, 0x009dd8c0, t, e, 0x00785520);
    return F.v(0x1c, t, 8, e, i);
  });

  // 007858a0 (thiscall on that list; a person, a club, a byte; ret 0xc):
  // the byte added to the entry of the two (bsearch; 10 at most), or a new
  // entry. A key entry at E-0xc, its address at E-0x10.
  def(0x007858a0, 3, 'u32', (R, t, p, club, n) => {
    const F = frame(R), { m, E, g } = F;
    t = u32(t); p = u32(p); club = u32(club); n = u32(n);
    F.sv(0x14, 'ebx'); F.sv(0x18, 'esi');
    g.ebx = n; g.esi = t;
    m.w32(u32(E - 0x10), u32(E - 0xc));
    if (i8(n) < 1) { h('591a'); return u32(E - 0xc); }             // never: its caller gives 1
    F.sv(0x1c, 'ebp'); F.sv(0x20, 'edi');
    g.ebp = club; g.edi = p;
    m.w32(u32(E - 0xc), p); m.w32(u32(E - 8), club);
    const list = m.u32(u32(t + 4));
    if (list !== 0) {
      const hit = F.c(0x38, 0x00a400a6, null, u32(E - 0x10), list, m.u32(u32(t + 8)), 4, 0x00785520);
      if (hit !== 0) {
        h('58ef');
        const e = m.u32(hit);
        m.w8(u32(e + 8), m.u8(u32(e + 8)) + n);
        if (m.i8(u32(e + 8)) > 0xa) { h('58ff'); m.w8(u32(e + 8), 0xa); }
        return e;
      }
    }
    h('590c');                                                     // untested
    return F.c(0x34, 0x00785800, t, p, club, n, 1);
  });

  // 0076a980 (thiscall on a player; a byte; ret 4): its state +0x85. Above
  // 0 no more than +0x16 less +0x14, and three tenths of +0x14 at most;
  // below 0 the same bound the other way. The argument's slot is reused;
  // eax is dropped (00633cf0 returns it, 0063987a does not read it).
  def(0x0076a980, 1, null, (R, t, n) => {
    const F = frame(R), { m, E } = F;
    t = u32(t);
    F.sv(4, 'esi');
    const a = u32(t + 0x85), arg = u32(E + 4);
    const v = i8(n), now = m.i16(u32(t + 0x14)), lim = now * f64(m, 0x00ae5260);
    m.w8(a, v);
    if (v > 0) {
      const top = m.i16(u32(t + 0x16));
      m.w32(arg, now);
      if (v + now > top) { h('a9a6'); m.w8(a, top - now); }
      const x = m.i8(a);
      m.w32(arg, x);
      if (x > lim) { h('a9d4'); m.w8(a, ftol(lim)); }
    } else if (v < 0) {
      m.w32(arg, u32(-v));
      if (lim < -v) { h('aa0f'); m.w8(a, ftol(now * f64(m, 0x00bf8d20))); }
    }
    return 0;
  });

  // 00632d20 (thiscall; a player, a group of the club, a contract; ret
  // 0xc): the team-mate with the most pull on a player who wants to better
  // himself: the player's +0x16c and +0x164 bytes, his days at the club
  // (vf 0xa0) and a group of kind 0 let it through; each member of the
  // group (+0x5c) is weighed; the best above -10000, or 0. Locals from
  // S = E-0x30: +0 the running weight (a float before that), +4 the
  // season's object, +8 the best, +0xc the index, +0x10 the result, +0x14
  // a number, +0x1c and +0x24 two dates.
  def(0x00632d20, 3, 'u32', (R, t, p, grp, con) => {
    const F = frame(R), { m, E, g } = F;
    p = u32(p); grp = u32(grp); con = u32(con);
    F.sv(4, 'ebp');
    const B0 = u32(E - 4);
    const S = u32((B0 & ~7) - 0x2c);
    const o = x => E - S - x;                    // the offset of S+x for the frame's calls
    F.sv(o(-4), 'ebx'); F.sv(o(-8), 'esi'); F.sv(o(-0xc), 'edi');
    const K = o(-0x10);                          // esp of a call without arguments
    g.ebp = B0;
    m.w32(u32(S + 0x10), 0);
    m.w32(u32(S + 8), 0xffffd8f0);
    const sea = g.esi = F.c(K + 4, REG, null, m.u8(0x00d0d30c));
    if (sea === 0 || m.u32(u32(sea + 8)) === 0) { h('2d5b'); return 0; }     // untested
    if (F.c(K, 0x007ce5f0, m.u32(u32(sea + 8))) === 0) { h('2d68'); return 0; } // untested
    const wx = F.c(K, 0x007ce5f0, m.u32(u32(sea + 8)));
    g.edi = p;
    m.w32(u32(S + 4), wx);
    if (p === 0) return 0;                                         // never
    g.ebx = grp;
    if (grp === 0 || wx === 0) return 0;                           // never
    const id = () => m.i32(u32(vb(m, p) + 8));
    let x = g.esi = id();
    if (F.b(K, p, 0x16c) < x % 6 + 6) { h('2dc1'); return 0; }
    x = g.esi = id();
    if (F.b(K, p, 0x164) > 0xf - x % 6) { h('2df5'); return 0; }
    x = g.esi = id();
    const joined = F.v(K, vb(m, p), 0xa0);
    if (i32(F.c(K + 4, 0x00975770, TODAY, joined)) < x % 0x1c + 0xe) { h('2e2f'); return 0; }
    if (m.u32(u32(grp + 0x20)) !== 0) { h('2e3a'); return 0; }
    m.w32(u32(S + 0xc), 0);
    if (m.i16(u32(grp + 0x64)) <= 0) return 0;                     // untested
    const lst = u32(grp + 0x5c);
    const pl = q => F.c(K, 0x00722050, q);
    const weigh = i => {
      const it = F.v(K + 4, lst, 0x24, u32(i));
      if (it === 0) return;                                        // untested
      const q = g.esi = vb(m, it);
      if (q === 0 || pl(q) === 0) { h('2e7d'); return; }
      if (F.v(K, pl(q), 0x80) === 0) { h('2e96'); return; }        // untested
      if (F.v(K, q, 0x144) & 0xff) { h('2ea8'); return; }
      if (q === F.c(K, 0x007ce5c0, vb(m, p))) { h('2ebf'); return; }
      if (i32(id() + m.i32(u32(q + 8))) % 3 === 0) { h('2edc'); return; }
      if (F.b(K + 4, p, 0x1a4, q)) { h('2ef9'); return; }
      if (i8(F.v(K, q, 0x170)) < 0xb) {
        // the two players' positions
        const y = g.ebx = pl(q);
        const d1 = F.c(K + 4, 0x0071e9d0, F.v(K + 4, p, 0x80), u32(S + 0x1c));
        m.w32(S, d1);
        const d2 = F.c(K + 4, 0x0071e9d0, F.v(K + 4, y, 0x80), u32(S + 0x24));
        if (m.u16(u32(m.u32(S) + 4)) === m.u16(u32(d2 + 4))) { h('2f52'); return; }
        h('2f58');
      }
      if (con === 0) return;                                       // never
      if (pl(q) === 0) return;                                     // never
      if (i16(F.v(K, pl(q), 0x10)) <= 0x109a) { h('2f84'); return; }
      const y = pl(q);
      const rep = m.u16(u32(grp + 0x48));
      g.ebx = lo16(g.ebx, rep);
      if (i16(F.v(K, y, 0x10)) <= i16(rep) - 0x2ee) { h('2fad'); return; }
      if (F.v(K, q, 0x154) & 0xff) { h('2fbf'); return; }
      if (i16(F.v(K, pl(q), 4)) <= 0x64) { h('2fd7'); return; }
      const hist = g.ebx = F.c(K, 0x007cb1f0, pl(q));
      if (hist === 0) { h('2fef'); return; }                       // untested
      const c65 = f64(m, 0x00ab6e90);
      const f7 = (a, b) => { w64(m, u32(E - (K + 4)), c65); return withRegs(R, g, () => figure(R, u32(E - (K + 0x10)), hist, a, b, m.u32(u32(E - (K + 4))), m.u32(u32(E - K)))); };
      const r1 = Math.fround(f7(0, 5)); wf32(m, u32(S + 0x14), r1);
      const r2 = Math.fround(f7(0x1f, 5)); wf32(m, S, r2);
      let w = i16(F.v(K, pl(q), 0x10));
      g.ebx = u32(w);
      if (r1 > 5) {
        const avg = () => { w64(m, u32(S + 0x14), r2); return withRegs(R, g, () => at(R, u32(E - (K + 4)), 0x007cb100, m.u32(u32(S + 4)), 1)); };
        if (r2 > f64(m, 0x00ab6eb0) + avg()) { h('3077'); w += 0x1f4; }
        else if (r2 > f64(m, 0x00adb5f0) + avg()) { h('30a9'); w += 0xfa; }
        else h('30a7');
      } else h('304b');
      g.ebx = u32(w);
      if (F.b(K + 4, p, 0x1a8, q)) { h('30c8'); w += 0x4e2; g.ebx = u32(w); }
      if (i8(F.v(K, pl(q), 0xd0)) === 0x14) { h('30e3'); w += 0x4b; g.ebx = u32(w); }
      else if (i8(F.v(K, pl(q), 0xd0)) > 0xf) { h('30fd'); w += 0x32; g.ebx = u32(w); }
      if (i8(F.v(K, q, 0x174)) > 0xf) { h('310e'); w += 0xfa; }
      else if (i8(F.v(K, q, 0x174)) < 6) { h('3124'); w -= 0x64; }
      w = i32(w + i32(id() + m.i32(u32(q + 8))) % 0x1f4);
      g.ebx = u32(w);
      m.w32(S, w);
      const st = i8(F.v(K, con, 0x20));
      if (st === 1) { w += 0x2ee; h('3166'); } else if (st === 2) { w += 0x12c; h('315e'); } else if (st === 3) { w += 0x96; h('3156'); }
      g.ebx = u32(w);
      m.w32(S, w);
      const nat = g.ebx = F.v(K, vb(m, p), 0x60);
      if (nat !== F.c(K, 0x0074d2f0, grp)) {
        const pb = g.ebx = vb(m, p);
        const qn = F.v(K, q, 0x60);
        m.w32(u32(S + 0x14), qn);
        if (qn === F.v(K, pb, 0x60)) {
          if (m.u32(u32(con + 0x28)) & 0x20020) { h('31c8'); w += 0x6d6; }   // untested
          else {
            const d = F.v(K, vb(m, p), 0xa0);
            if (i32(F.c(K + 4, 0x00975770, TODAY, d)) < 0x15e && F.b(K + 4, p, 0x28, 0) < 0x18) { h('3210'); w += 0xfa; }
            else { h('321b'); w += 0x7d; }
          }
        } else h('31b5');
      } else h('318d');
      if (w > m.i32(u32(S + 8))) { h('322e'); m.w32(u32(S + 0x10), q); m.w32(u32(S + 8), w); }
    };
    for (let i = 0; ;) {
      weigh(i);
      g.ebx = grp;
      i++;
      m.w32(u32(S + 0xc), i);
      if (!(i16(i) < m.i16(u32(grp + 0x64)))) break;
    }
    return m.u32(u32(S + 0x10));
  });

  // 00633cf0 (thiscall on the morale manager; a player; ret 4; the caller
  // drops eax): the player's state +0x85 anew. The mood of his contract
  // and his character give the start; his moods, his team-mate (00632d20),
  // his age and ability take chance amounts off it; 0076a980 keeps it.
  //   E-0x14 his club, E-0x18 the team-mate, E-0x1c the contract, E-0x20
  //   the die's size, E-0x24 the state (byte), E-0x25 the moods' count
  const MOOD = [   // the mood byte's bound; the factors' addresses: +0x174 of 15 up, +0x17c up to 5, others
    [0x00bf8d28, 0x00bf8d20, 0x00bf3398],   // up to -80
    [0x00bf8d18, 0x00adb6f8, 0x00bf8d10],   // up to -60
    [0x00ab6e98, 0x00bf3398, 0x00bf8d08],   // up to -40
    [0x00becc38, 0x00bf8d28, 0x00ab6e98],   // up to 0
  ];
  const MOOD80 = [0x00adb640, 0x00ab6eb0, 0x00adb5f0], MOOD60 = [0x00bf8d40, 0x00bf8d38, 0x00bf8d30];
  def(0x00633cf0, 1, null, (R, t, p) => {
    const F = frame(R), { m, E, g } = F;
    t = u32(t); p = u32(p);
    const arg = u32(E + 4);
    F.sv(0x2c, 'ebx'); F.sv(0x30, 'esi');
    g.esi = p; g.ebx = t;
    const st = u32(E - 0x24), take = n => m.w8(st, m.u8(st) - n);
    m.w8(st, 0);
    if (F.v(0x34, vb(m, p), 0x90) === 0) { h('3d16'); return 0; }  // untested
    F.sv(0x34, 'edi');
    const grp = g.edi = F.c(0x38, 0x00723c90, vb(m, p));
    if (grp === 0) return 0;                                       // never
    F.sv(0x38, 'ebp');
    const con = g.ebp = F.v(0x40, vb(m, p), 0xe4, grp);
    m.w32(u32(E - 0x1c), con);
    if (con === 0) return 0;                                       // never
    const club = F.v(0x3c, vb(m, p), 0x98);
    m.w32(u32(E - 0x14), club);
    if (club === 0) { h('3d74'); return 0; }                       // untested
    const mate = F.c(0x48, 0x00632d20, t, p, grp, con);
    m.w32(u32(E - 0x18), mate);
    const mood = m.i8(u32(con + 0x30));
    const row = mood >= 0x50 ? MOOD80 : mood >= 0x3c ? MOOD60 : mood <= -80 ? MOOD[0] : mood <= -60 ? MOOD[1]
      : mood <= -40 ? MOOD[2] : mood <= 0 ? MOOD[3] : null;
    if (row) {
      const k = F.b(0x3c, p, 0x174) >= 0xf ? 0 : F.b(0x3c, p, 0x17c) <= 5 ? 1 : 2;
      h('3d8d:' + (row === MOOD80 ? 80 : row === MOOD60 ? 60 : MOOD.indexOf(row)) + k);
      const a = i16(F.v(0x3c, p, 4));
      m.w32(arg, a);
      m.w8(st, ftol(a * f64(m, row[k])));
    } else h('40c3');
    if (m.u32(u32(con + 0x28)) & 0x100000) { h('40d1'); take(F.rnd(0x40, 5)); }
    if (m.i8(u32(p + 0x85)) > -15) {
      if (F.rnd(0x40, F.b(0x3c, p, 0x174)) === 0) {
        let q = g.edi = F.c(0x3c, 0x007cb1f0, p);
        if (q !== 0) {
          const r = F.rnd(0x40, 0x14);
          q = g.edi = u32(q + 0x24); g.ebx = u32(r);
          const y = i8(F.c(0x40, 0x007c96c0, null, q));
          g.ebx = u32(r + 0x23);
          if (y > r + 0x23) { h('4141'); take(F.rnd(0x40, 0x14)); } else h('413f');
        } else h('411b');                                          // untested
      }
    } else h('40e8');
    // the die
    let die;
    const cap = add => {          // 00000085 and vf 4 against vf 0x174 and a constant
      const s = m.i8(u32(p + 0x85)); g.ebx = lo(g.ebx, s);
      const b = g.edi = vb(m, p);
      const n = i16(F.v(0x3c, p, 4)) + s; g.ebp = u32(n);
      return n - (i8(F.v(0x3c, b, 0x174)) + add);
    };
    const id = () => m.i32(u32(vb(m, p) + 8));
    if ((F.v(0x3c, p, 0x44) & 0xff) === 0 && (m.u32(u32(con + 0x28)) & 0x30321) !== 0) {
      if (cap(0x50) < 0) {
        h('41a5');
        const i = id(); g.ebp = u32(i); g.edi = vb(m, p);
        const a = F.b(0x3c, p, 0x174); g.ebx = u32(a);
        const n = F.b(0x3c, p, 0x16c) + a * 2 + 0xa + i % 0x14;
        g.edi = 0x14;
        m.w32(arg, n);
        die = ftol(n * f64(m, 0x00adb650));
      } else if (cap(0x7d) > 0) {
        h('422d');
        const i = id(); g.ebp = u32(i); g.edi = vb(m, p);
        const a = F.b(0x3c, p, 0x174); g.ebx = lo16(g.ebx, a);
        const e = F.b(0x3c, p, 0x16c);
        const n = u32(g.ebx + lo16(g.eax, e)); g.ebx = n;
        die = i32(n + i % 0xf + 5);
      } else {
        h('4276');
        const i = id(); g.ebp = u32(i); g.edi = vb(m, p);
        const a = F.b(0x3c, p, 0x174) << 1;
        m.w32(arg, a);
        wf32(m, u32(E - 0x20), a);
        const e = F.b(0x3c, p, 0x16c);
        m.w32(arg, e);
        m.w32(arg, i % 0x14);
        const n = e + a + i % 0x14 + 5;
        die = ftol(n + n);
      }
    } else if (cap(0x50) < 0) {
      h('4312');
      const i = id(); g.ebx = u32(i); g.edi = g.ebp = vb(m, p);
      let n = F.b(0x3c, p, 0x168); m.w32(arg, n);
      n += F.b(0x3c, p, 0x174); m.w32(arg, n);
      n += F.b(0x3c, p, 0x170) + i % 0x14 + 0xa; m.w32(arg, n);
      g.edi = 0x14;
      die = ftol(n * f64(m, 0x00adb650));
    } else {
      const over = cap(0x8c) > 0;
      const i = id(); g.ebx = u32(i); g.edi = g.ebp = vb(m, p);
      if (over) {
        h('43db');
        // (the upper halves are what the calls left in eax)
        const w16 = s => { const y = F.b(0x3c, p, s); return lo16(g.eax, y); };
        let n = w16(0x170); m.w32(arg, n);
        n = u32(n + w16(0x168)); m.w32(arg, n);
        n = u32(n + w16(0x174));
        g.edi = 0xf;
        die = i32(n + i % 0xf + 5);
      } else {
        h('4437');
        let n = F.b(0x3c, p, 0x174); m.w32(arg, n);
        n += F.b(0x3c, p, 0x170); m.w32(arg, n);
        n += F.b(0x3c, p, 0x168) + i % 0x14 + 5; m.w32(arg, n);
        g.edi = 0x14;
        die = ftol(n + n);
      }
    }
    const DIE = u32(E - 0x20);
    const setDie = () => { g.ebp = u32(die); m.w32(DIE, die); };
    g.edi = mate;
    setDie();
    if (mate !== 0) {
      let k;
      let same = false;
      if (m.u32(u32(con + 0x28)) & 0x20020) {                      // untested
        const n1 = g.ebx = F.v(0x3c, vb(m, p), 0x60);
        same = F.v(0x3c, mate, 0x60) === n1;
      }
      if (same) { h('44df'); k = F.b(0x3c, p, 0x16c); g.edi = lo16(g.edi, k); }   // untested
      else {
        h('44f9');
        const a = F.b(0x3c, p, 0x16c);
        m.w32(arg, a);
        k = ftol(a * f64(m, 0x00ab6c28));
        if (i16(k) < 1) { h('452b'); k = 1; }
        g.edi = u32(k);
      }
      if (F.b(0x40, p, 0x28, 0) > 0x17 || i16(F.v(0x3c, p, 0x10)) > 0x109a) {
        h('4554');
        k = F.rnd(0x40, i16(k)); g.edi = u32(k);
      } else { h('4552'); k = i32(g.edi); }
      die = i32(die + k);
      setDie();
    }
    // the young and unknown whose contract's byte +0x32 asks for more
    if (i16(F.v(0x3c, p, 0xc)) < 0xea6 && F.b(0x40, p, 0x28, 0) < 0x13) {
      const a = F.b(0x3c, p, 0x170);
      m.w32(arg, a);
      let bl = i8(ftol(a * f64(m, 0x00ab6c28) + f64(m, 0x00adb608)));
      const set = v => { bl = i8(v); g.ebx = lo(g.ebx, bl); };
      set(bl);
      if (F.b(0x40, p, 0x28, 0) < 0x11) { h('45dd'); set(bl - 3); }
      else if (F.b(0x40, p, 0x28, 0) === 0x11) { h('45f9'); set(bl - 1); }
      else h('45f7');
      g.edi = club;
      if (F.c(0x3c, 0x004027f0, club) !== 0 && m.u32(u32(F.c(0x3c, 0x004027f0, club) + 0x30)) !== 0) {
        const cr = m.u16(u32(m.u32(u32(F.c(0x3c, 0x004027f0, club) + 0x30)) + 0x60));
        m.w16(u32(E - 0x10), cr);
        const x = i16(F.c(0x3c, 0x00754570, club));
        m.w32(arg, i16(cr));
        const y = (i16(cr) * f64(m, 0x00ab6eb0) + f64(m, 0x00af0f60)) * x;
        if (y > 7750) { h('466d'); set(bl - 2); }
        else if (y > 5750) { h('4681'); set(bl - 1); }
        else if (y < 3750) { h('4694'); set(bl + 1); }
        else h('4692');
      } else h('461a');                                            // untested
      if (bl < 0) { h('469a'); set(0); }                           // untested
      if (m.i8(u32(con + 0x32)) > bl) {
        h('46a5');
        const n = i8(7 - bl);
        take(F.rnd(0x40, n >= 2 ? n : 2));
      } else h('46a3');
    }
    g.edi = con;
    if (m.u32(u32(con + 0x28)) & 0x40000) {                        // untested
      if (i16(die) > i16(0x19 - F.b(0x3c, p, 0x170))) {
        h('46f7');                                                 // untested
        const y = F.b(0x3c, p, 0x170);
        die = i32(lo16(g.eax, y) + die - 0x19); setDie();
        if (i16(die) < 1) { h('471d'); die = 1; setDie(); }        // untested
      }
    }
    if (i8(F.v(0x3c, p, 0x84)) > 0xe) { h('4734'); die = i32(die * 2 + 0xa); setDie(); }
    else if (i8(F.v(0x3c, p, 0x8c)) > 0xe) {
      h('4748');
      m.w32(arg, i16(die));
      die = ftol(i16(die) * f64(m, 0x00adb5c8) + f64(m, 0x00becc58)); setDie();
    }
    // each of the moods
    const m0 = m.u32(u32(con + 0x28)), m1 = m.u32(u32(con + 0x2c));
    if ((m0 | m1) !== 0) {
      const cnt = countBits(m0, m1);
      const mb = m.i8(u32(con + 0x30));
      g.ebx = lo(g.ebx, mb);
      m.w8(u32(E - 0x25), cnt);
      m.w32(u32(E - 8), m0); m.w32(u32(E - 4), m1);
      // 006347b7 movsx cx, bl keeps the upper half of the ecx the vf 0x174
      // call left: the player's thunk 0076dcc0 leaves this - [this-4] + 0xcc
      // (then 0075f3d0 keeps ecx); lea edi at 006347be adds all of it
      const vb174 = vb(m, p), at174 = m.u32(u32(m.u32(vb174) + 0x174));
      const a = F.b(0x3c, p, 0x174), e = lo16(g.eax, a);
      const cx = at174 === 0x0076dcc0 ? u32(vb174 - m.i32(u32(vb174 - 4)) + 0xcc) : 0;   // other targets untested
      let n = u32(e * 3 + lo16(cx, mb) + 0x64);
      g.edi = n;
      const b2 = F.b(0x3c, p, 0x16c);
      m.w8(arg, 0);
      n = u32(n + 2 * lo16(g.eax, b2));
      m.w32(u32(E - 0xc), n);
      if (cnt > 0) {
        const L = u32(E - 8), H = u32(E - 4), OLD = u32(E - 0x10);
        for (;;) {
          let bx = 0;
          g.ebx = 0;
          m.w32(OLD, 0);
          const [x, y] = firstBit(m.u32(L), m.u32(H));
          g.edi = x; g.ebp = y; g.eax = x;
          if ((x | y) === 0) { h('4811'); break; }                 // never: as many as were counted
          let skip = false;
          if (x & 1) { h('4820'); skip = (F.v(0x3c, p, 0x44) & 0xff) !== 0; }
          else if (x & 0x20020) {                                  // untested
            if (mate !== 0) {
              const n1 = g.ebx = F.v(0x3c, vb(m, p), 0x60);
              if (F.v(0x3c, mate, 0x60) === n1) {
                h('489a');                                         // untested
                const v = F.b(0x3c, p, 0x16c);
                bx = u32(lo16(g.eax, v) * 5);
              } else { h('48b7'); bx = m.u32(OLD); }               // untested
              g.ebx = bx;
            } else h('4878');
          } else if (x & 0x8000000) { h('4855'); skip = (F.v(0x3c, vb(m, p), 0x154) & 0xff) !== 0; }
          if (!skip) {
            const w = i8(F.c(0x44, 0x007632c0, con, x, y));
            const r = F.rnd(0x40, w * 6);
            m.w32(OLD, r);
            if (F.rnd(0x40, m.i16(u32(E - 0xc)) + i16(bx)) < m.i32(OLD)) { h('48f8'); take(F.rnd(0x40, 5)); }
          } else h('4908');
          m.w32(H, m.u32(H) & ~y); m.w32(L, m.u32(L) & ~x);
          const i = i8(m.u8(arg) + 1);
          m.w8(arg, i);
          if (!(i < i8(cnt))) break;
        }
        g.ebp = u32(die);
      }
    }
    // a player whose form lets his coach down
    done: {
      const pos = F.v(0x3c, vb(m, p), 0x9c);
      if ((F.c(0x40, 0x00722520, null, pos) & 0xff) === 0) { h('4959'); break done; }
      if (F.rnd(0x40, i16(die)) !== 0) break done;
      h('4975');
      take(F.rnd(0x40, 8));
      const hist = g.edi = F.c(0x3c, 0x007cb1f0, p);
      if (hist === 0) { h('4990'); return 0; }                     // untested
      const c65 = f64(m, 0x00ab6e90);
      const f7 = (a, b) => { w64(m, u32(E - 0x40), c65); return withRegs(R, g, () => figure(R, u32(E - 0x4c), hist, a, b, m.u32(u32(E - 0x40)), m.u32(u32(E - 0x3c)))); };
      const f1 = Math.fround(f7(0, 5)); wf32(m, arg, f1);
      const f2 = Math.fround(f7(0x1f, 5)); wf32(m, u32(E - 0xc), f2);
      g.ebx = club;
      const man = g.edi = m.u32(u32(club + 0xb4));
      if (man === 0) { h('49d8'); break done; }
      const r = F.rnd(0x40, i8(ftol(f1)));
      g.ebp = u32(r);
      if (r <= i8(F.v(0x3c, man, 0x44) + 0xa)) { h('4a05'); break done; }
      if (!(f2 < f64(m, 0x00bf8cf8))) { h('4a1a'); break done; }   // untested
      h('4a1c');                                                   // untested
      const a = i8(F.v(0x3c, man, 0x38));
      const a2 = u32(lo16(g.eax, a) << 1); g.ebp = a2;
      const b = i8(F.v(0x3c, man, 0x44));
      if (F.rnd(0x40, i16(b - a2 + 0x2d)) !== 0) break done;       // untested
      h('4a53');                                                   // untested
      g.edi = m.u32(vb(m, p));
      const mb2 = F.c(0x44, 0x007ce5c0, vb(m, m.u32(u32(club + 0xb4))));
      F.v(0x48, vb(m, p), 0x1c0, mb2, 0x32, 0);
    }
    return F.c(0x40, 0x0076a980, p, m.u32(st));
  });

  // 00639580 (thiscall on the morale manager): the people from its +8 up
  // to +0xc (the slice 006356d0 sets). A staff member of a nation with a
  // club list may ask for work at its first club (00785800, 007858a0; his
  // byte +0x78); a player with a contract and moods, or at a club of note,
  // may lose the moods 0x200 and 0x400 and, on some days, gets his state
  // anew (00633cf0).
  def(0x00639580, 0, 'u32', (R, t) => {
    const F = frame(R), { m, E, g } = F;
    t = u32(t);
    F.sv(0x10, 'ebx');
    let i = m.i32(u32(t + 8));
    g.ebx = u32(i);
    const all = m.u32(0x00d54efc);
    m.w32(u32(E - 8), all);
    m.w32(u32(E - 0xc), t);
    if (i >= m.i32(u32(t + 0xc))) { h('9597'); return all; }       // untested
    F.sv(0x14, 'ebp'); F.sv(0x18, 'esi'); F.sv(0x1c, 'edi');
    const tmp = u32(E - 4);
    const one = () => {
      const lst = m.u32(all);
      const p = g.ebp = i < m.i32(u32(lst + 8)) ? F.v(0x24, lst, 0x24, u32(i)) : 0;
      const s = g.esi = F.c(0x20, 0x00722030, p);
      staff: if (s !== 0) {
        if (F.v(0x20, vb(m, s), 0x90) === 0) break staff;
        if (F.c(0x20, 0x0074d2f0, F.v(0x20, vb(m, s), 0x90)) === 0) break staff;   // untested
        const nat = F.c(0x20, 0x0074d2f0, F.v(0x20, vb(m, s), 0x90));
        if (m.u8(u32(nat + 0x9c)) === 0) { h('962a'); break staff; }
        const club = g.edi = F.v(0x24, u32(nat + 0x94), 0x24, 0);
        if (club === 0) break staff;                               // untested
        if (m.i8(u32(s + 0x78)) >= 0xa) { h('9647'); break staff; }
        const a = F.b(0x20, s, 0x160);
        m.w32(tmp, a);
        if (F.rnd(0x24, ftol(f64(m, 0x00adb7d0) - a * f64(m, 0x00ab6d20))) !== 0) break staff;
        F.c(0x20, 0x0075efe0, s);
        const n = m.i8(u32(s + 0x78));
        if (n === 1) { h('9696'); F.c(0x30, 0x00785800, m.u32(0x00d54fb4), p, club, 1, 1); }
        else if (n <= 0xa) { h('96ad'); F.c(0x2c, 0x007858a0, m.u32(0x00d54fb4), p, club, 1); }
      }
      const q = g.esi = F.c(0x20, 0x00722050, p);
      if (q === 0) return;
      const grp = g.ebp = F.c(0x20, 0x00723c90, vb(m, q));
      if (grp === 0) return;
      const con = g.edi = F.v(0x24, vb(m, q), 0xe4, grp);
      if (con === 0) return;
      const comp = () => m.u32(u32(grp + 0x30));
      if ((m.u32(u32(con + 0x28)) | m.u32(u32(con + 0x2c))) === 0) {
        if (comp() === 0) { h('9712'); return; }
        if ((F.v(0x24, comp(), 0x1c, 1) & 0xff) === 0) { h('9721'); return; }
        if (F.c(0x20, 0x0074d2f0, grp) !== 0 && m.u8(u32(F.c(0x20, 0x0074d2f0, grp) + 0xbf)) === 0
          && m.i16(u32(grp + 0x48)) < 0x1a5e) { h('9749'); return; }
      }
      const id = () => m.i32(u32(vb(m, q) + 8)), day = () => m.i16(DAY);
      if ((m.u32(u32(con + 0x28)) & 0x200) && (id() + day()) % 7 === 0 && F.rnd(0x24, F.b(0x20, q, 0x174) + 1) !== 0) {
        h('97a3');
        F.c(0x28, 0x007630c0, con, 0x200, 0);
      }
      if ((m.u32(u32(con + 0x28)) & 0x400) && (id() + day()) % 5 === 0 && F.rnd(0x24, F.b(0x20, q, 0x174) + 5) !== 0) {
        h('9807');
        F.c(0x28, 0x007630c0, con, 0x400, 0);
      }
      const today = g.edi = m.u32(DAY);
      let go = (F.c(0x28, 0x0062f820, t, today, F.c(0x20, 0x007ce5c0, vb(m, q))) & 0xff) !== 0;
      if (!go && comp() !== 0) go = (F.v(0x24, comp(), 0x1c, 1) & 0xff) !== 0;
      if (!go) go = i16(F.v(0x20, q, 0x10)) >= 0x128e;
      if (!go) { h('9858'); go = id() % 7 + day() === 0; }
      if (go) F.c(0x24, 0x00633cf0, t, q);
      else h('9873');
    };
    let last;
    do {
      one();
      i++;
      g.ebx = u32(i);
      last = m.i32(u32(t + 0xc));
    } while (i < last);
    return u32(last);
  });

  // ---- 00644440 and what a contract's owner makes of his club ------------------

  // 00634aa0 (thiscall on the morale manager; a player, a club's group, low
  // and high dword, set or cleared; ret 0x14; al dropped by every caller):
  // a line in a log file when the object under key 00d0d309 has its byte
  // +0x114 set. No save has it.
  def(0x00435a20, 0, 'u8', (R, t) => R.m.u8(u32(u32(t) + 0x114)));
  def(0x00634aa0, 5, null, (R, t, p, grp, a, b, on) => {
    const F = frame(R), { E, g } = F;
    const off = seh(R, E, 0x00a68ad6);
    F.sv(0x428, 'ebx');
    const o = F.c(0x430, REG, null, F.m.u8(0x00d0d309));
    g.ebx = 0;
    if (o !== 0 && (F.c(0x42c, 0x00435a20, o) & 0xff) !== 0) stop(0x00634ae5, 'the morale log');
    off();
  });

  // 00612b10 (thiscall on a club table; a club; ret 4): its 0x44-byte
  // record by the club's id, or 0
  def(0x00612b10, 1, 'u32', (R, t, club) => {
    const m = R.m;
    t = u32(t); club = u32(club);
    if (club === 0) { h('2b38'); return 0; }                       // never
    const i = m.i32(u32(club + 8));
    if (i < 0 || i > m.i32(u32(m.u32(m.u32(u32(t + 0x14))) + 8))) { h('2b38'); return 0; }  // untested
    const a = m.u32(u32(t + 8));
    return a === 0 ? 0 : u32(Math.imul(i, 0x44) + a);
  });

  // 006356d0 / 00635740 (thiscall on the morale manager; a count; ret 4):
  // the next slice of the people (+8..+0xc) or the clubs (+0x10..+0x14):
  // a 73rd of the list, kept from the first call (value and guard bit)
  for (const [addr, val, guard, list, from] of [[0x006356d0, 0x00d51a78, 0x00d51a7c, 0x00d54efc, 8],
    [0x00635740, 0x00d51a80, 0x00d51a84, 0x00d54edc, 0x10]]) {
    def(addr, 1, 'u32', (R, t, n) => {
      const F = frame(R), { m } = F;
      t = u32(t); n = i32(n);
      F.sv(4, 'esi');
      let k;
      if (m.u8(guard) & 1) k = m.i32(val);
      else {
        h(hx(addr).slice(-4) + ':first');
        m.w32(guard, m.u32(guard) | 1);
        k = i32(m.i32(u32(m.u32(m.u32(list)) + 8)) / 73);
        m.w32(val, k);
      }
      const to = m.i32(u32(t + from + 4));
      if (to === n) { h(hx(addr).slice(-4) + ':wrap'); m.w32(u32(t + from), 0); m.w32(u32(t + from + 4), k); return u32(k); }
      m.w32(u32(t + from), to);
      k = i32(k + to);
      if (k > n) { h(hx(addr).slice(-4) + ':end'); m.w32(u32(t + from + 4), n); return u32(k); }
      m.w32(u32(t + from + 4), k);
      return u32(k);
    });
  }

  // 0062f880 (thiscall; a player, his contract; ret 8; al): does the matter
  // reach him at all: his bytes +0x16c, +0x174, +0x17c, +0x170 against
  // dice, his age, standing and the contract's status
  def(0x0062f880, 2, 'u8', (R, t, p, con) => {
    const F = frame(R), { m, E, g } = F;
    p = u32(p); con = u32(con);
    F.sv(0xc, 'ebx'); F.sv(0x10, 'esi');
    g.esi = p; g.ebx = con;
    if (p === 0 || con === 0) return 0;                            // never
    F.sv(0x14, 'ebp');
    const club = g.ebp = F.v(0x18, vb(m, p), 0x98);
    if (club === 0) return 0;                                      // untested
    const f = s => F.b(0x18, p, s);
    if (f(0x16c) > 0xf && f(0x174) > 0xf && f(0x17c) > 0xf) { h('f908'); return 0; }
    if (f(0x16c) > 0xf && f(0x174) > 0xf && F.rnd(0x1c, 0x1f4) !== 0) { h('f94f'); return 0; }
    if (f(0x16c) > 0xf && f(0x17c) > 0xf && F.rnd(0x1c, 0x1f4) !== 0) { h('f996'); return 0; }
    if (f(0x174) > 0xf && f(0x17c) > 0xf && F.rnd(0x1c, 0x1f4) !== 0) { h('f9dd'); return 0; }
    F.sv(0x18, 'edi');
    const w = s => F.b(0x1c, p, s);
    const die = n => { const r = F.rnd(0x20, n); g.edi = u32(r); return r; };
    let r = die(6);
    if (w(0x174) < r) { h('fa08'); return 1; }
    r = die(6);
    if (w(0x17c) < r) { h('fa3e'); return 1; }
    r = die(6);
    if (w(0x16c) < r) { h('fa6a'); return 1; }
    const low = () => {
      if (F.b(0x20, p, 0x28, 0) >= 0x17) return false;
      for (const k of [1, 2, 3]) if (i8(F.v(0x1c, con, 0x20)) === k) return false;
      for (const s of [0x17c, 0x16c, 0x174]) { const d = die(5); if (w(s) <= d) return false; }
      const a = i16(F.v(0x1c, p, 0x10));
      m.w32(u32(E + 4), a);
      w64(m, u32(E - 8), a);
      const b = i16(F.c(0x1c, 0x00754570, club));
      m.w32(u32(E + 4), b);
      return b * f64(m, 0x00ae87d8) > a;
    };
    if (low()) { h('fb67'); return 0; }
    if (w(0x16c) === 1 && w(0x164) >= 0xa) { h('fb9e'); return 1; }          // untested
    const b = g.edi = vb(m, p);
    let n = i8(F.v(0x1c, b, 0x16c)); g.ebx = u32(n);
    n += i8(F.v(0x1c, b, 0x174)); g.ebx = u32(n);
    if (n < 0xa) { h('fbe9'); return 1; }
    for (const s of [0x16c, 0x174, 0x17c]) if (F.rnd(0x20, w(s) + 5) === 0) { h('fc5d'); return 1; }
    return F.rnd(0x20, w(0x170) + 5) === 0 ? 1 : 0;
  });

  // 00634ca0 (thiscall; a player, his contract, the club's group, two
  // dwords of conditions; ret 0x14; al): 1 when one of the conditions asked
  // for keeps the matter from him. Each bit is one test, in this order.
  //   E-0x14 a date; the last two arguments' slots hold another
  const MOOD_CAP = [0x28, 0x19, 0xf, -50, -75, -100, -100];
  def(0x00634ca0, 5, 'u8', (R, t, p, con, grp, a, b) => {
    const F = frame(R), { m, E, g } = F;
    p = u32(p); con = u32(con); grp = u32(grp); a = u32(a); b = u32(b);
    const off = seh(R, E, 0x00a68b78);
    F.sv(0x18, 'esi'); F.sv(0x1c, 'edi');
    if (p === 0 || con === 0 || grp === 0) { off(); return 1; }    // never
    F.sv(0x20, 'ebx'); F.sv(0x24, 'ebp');
    Object.assign(g, { esi: p, edi: grp, ebp: b });
    const v = (s, ...x) => F.b(0x28 + 4 * x.length, p, s, ...x);
    const pv = (s, ...x) => F.v(0x28 + 4 * x.length, p, s, ...x);
    const st = () => i8(F.v(0x28, con, 0x20));
    const age = () => v(0x28, 0);
    const club = () => F.c(0x28, 0x0074d2e0, grp), nat = () => F.c(0x28, 0x0074d2f0, grp);
    const tmp = u32(E + 4);
    const no = () => {
      if (b & 0x80) {
        const mood = i8(pv(0x19c));
        m.w8(tmp, mood);
        let x = 0;
        const k = i8(F.v(0x2c, vb(m, p), 0x158, grp)) - 1;
        if (k >= 0 && k <= 6) x = MOOD_CAP[k];
        g.ebx = lo(g.ebx, x);
        if (age() > 0x17) { h('4d5a'); x += 2 * v(0x164); }
        else if (age() > 0x13) { h('4d7c'); x += v(0x164); }
        else h('4d8b');
        x = i8(x);
        x = i8(x - v(0x16c));
        x = i8(x - v(0x174));
        x = x > 0x4b ? 0x4b : x < -100 ? -100 : x;
        if (mood > x) { h('4dc5'); return true; }
      }
      g.edi = a; g.ebx = con;
      if ((a & 2) && i8(F.v(0x28, con, 0x1c)) === 1) { h('4dd7'); return true; }
      if ((a & 4) && i16(pv(0x10)) < 0x109a) { h('4df1'); return true; }
      if ((a & 0x10) && (m.u8(u32(vb(m, p) + 0x10)) & 1)) { h('4e0d'); return true; }
      if ((a & 0x20) && (F.c(0x2c, 0x00722530, null, F.v(0x28, vb(m, p), 0x9c)) & 0xff)) { h('4e29'); return true; }  // untested
      if ((a & 0x40) && (pv(0x20) & 0xff)) { h('4e59'); return true; }
      if ((a & 0x80) && pv(0x2c) !== 0 && i16(F.c(0x2c, 0x007723d0, F.v(0x2c, p, 0x2c), 0)) > 0x78) { h('4e73'); return true; } // untested
      if ((a & 0x100) && i16(pv(0x10)) < 0x5dc) { h('4ea5'); return true; }  // untested
      if ((a & 0x400) && age() < 0x15) { h('4ec3'); return true; }
      if ((a & 0x1000000) && age() < 0x1a) { h('4eeb'); return true; }       // untested
      if ((b & 1) && age() > 0x22) { h('4f13'); return true; }               // untested
      if ((a & 0x800) && age() > 0x1e) { h('4f39'); return true; }
      if ((a & 0x40000) && age() > 0x18) { h('4f61'); return true; }         // untested
      if ((a & 0x20000000) && age() < 0x18) { h('4f89'); return true; }      // untested
      if ((a & 0x10000000) && age() < 0x13) { h('4fb1'); return true; }      // untested
      if ((a & 0x1000) && (m.u8(u32(con + 0x26)) & 9)) { h('4fd9'); return true; }
      if ((a & 0x2000) && st() === 7) { h('4ff0'); return true; }            // untested
      if ((b & 4) && m.i8(u32(con + 0x32)) > 0) { h('500c'); return true; }  // untested
      if ((b & 2) && m.u8(u32(con + 0x32)) === 0) { h('5022'); return true; }
      if ((a & 0x2000000) && st() !== 1 && st() !== 2 && st() !== 3 && m.u8(u32(con + 0x32)) === 0) { h('5038'); return true; }
      if (b & 8) {                                                           // untested
        const x = v(0x170) < 6 && v(0x17c) > 0xa ? 0 : v(0x170) < 6 ? 1 : v(0x170) >= 0xf && v(0x17c) <= 5 ? 3 : 2;
        g.ebx = lo(g.ebx, x);
        // (the three tests of the status can never all hold)
        if (st() === 1 && st() === 2 && st() === 3 && m.i8(u32(con + 0x32)) > x) return true;
        g.ebx = con;
      }
      if (b & 0x20) {
        const x = v(0x170) < 6 && v(0x17c) > 0xa ? 1 : v(0x170) < 6 ? 2 : v(0x170) >= 0xf && v(0x17c) <= 5 ? 4 : 3;
        if (m.i8(u32(con + 0x32)) > x) { h('5138'); return true; }
      }
      if ((a & 0x4000) && m.i8(u32(con + 0x33)) < 4) { h('51d8'); return true; }
      if ((a & 0x8000) && m.i8(u32(con + 0x32)) > 4) { h('51f3'); return true; }   // untested
      if ((a & 0x10000) && m.i8(u32(con + 0x32)) > 2) { h('520a'); return true; }  // untested
      g.ebx = grp;
      if (a & 0x20000) {                                                     // untested
        const c = m.u32(u32(grp + 0x30));
        if (c !== 0 && (F.v(0x2c, c, 0x1c, 1) & 0xff)
          && (F.c(0x2c, 0x007b7140, m.u32(u32(grp + 0x30)), TODAY) & 0xff) === 0) return false;
      }
      if ((b & 0x10) && club() !== 0 && i8(F.c(0x28, 0x00754400, club())) === -2) { h('5259'); return true; }   // untested
      if ((b & 0x100) && club() !== 0 && i8(F.c(0x28, 0x00754400, club())) === -1) { h('5285'); return true; }  // untested
      if (a & 0x80000) {                                                     // untested
        const s = F.v(0x30, con, 0x20);
        // (the two zeros below it are its last arguments)
        const c = F.c(0x38, 0x0074d2e0, grp);
        if (i32(F.c(0x3c, 0x0068b4b0, p, c, 0, s, 0, 0)) < 0x1388) return true;
      }
      const alien = () => F.c(0x34, 0x00723610, vb(m, p), grp, 1, 1) & 0xff;
      const own = () => {                                                    // untested
        const x = F.v(0x28, vb(m, p), 0x64);
        m.w32(tmp, x);
        return nat() === m.u32(tmp);
      };
      if ((a & 0x200000) && alien() && (F.v(0x28, vb(m, p), 0x64) === 0 || !own())) return true;                // untested
      if ((a & 0x100000) && (!alien() || (F.v(0x28, vb(m, p), 0x64) !== 0 && own()))) return true;              // untested
      if (a & 0x400000) {                                                    // untested
        for (const f of [0x0053e400, 0x0053e420]) {
          if (nat() !== 0 && F.c(0x28, f, nat()) !== 0) {
            m.w32(tmp, m.u32(vb(m, p)));
            const y = F.c(0x2c, f, F.c(0x2c, 0x0074d2f0, grp));
            if (F.v(0x30, vb(m, p), 0x1c, y, 1) & 0xff) return true;
          }
        }
      }
      if (a & 0x800000) {                                                    // untested
        m.w32(tmp, m.u32(vb(m, p)));
        if (F.v(0x2c, vb(m, p), 0x1b0, club()) & 0xff) return true;
      }
      if ((a & 0x8000000) && club() !== 0) {                                 // untested
        m.w32(tmp, m.u32(vb(m, p)));
        if (F.v(0x2c, vb(m, p), 0x1ac, club()) & 0xff) return true;
      }
      g.ebp = b & 0x40;
      if (b & 0x40) {
        const c = club();
        if (c !== 0 && i8(F.c(0x28, 0x00754400, c)) >= 0) { h('5527'); return true; }
      }
      g.ebp = con;
      if ((a & 0x4000000) && i8(F.v(0x28, con, 0x1c)) === 5) { h('5541'); return true; }     // untested
      if ((a & 0x80000000) && (F.v(0x28, vb(m, p), 0xcc) & 0xff)) { h('5557'); return true; } // untested
      if ((a & 1) && (F.v(0x28, vb(m, p), 0x154) & 0xff)) { h('5580'); return true; }
      if (a & 0x40000000) {                                                  // untested
        const x = F.c(0x2c, 0x0074f5b0, grp, 1);
        if (x !== 0 && F.c(0x28, 0x007ce5c0, vb(m, F.c(0x2c, 0x0074f5b0, grp, 1))) !== 0) {
          const y = F.c(0x2c, 0x0074f5b0, grp, 1);
          g.ebx = m.u32(vb(m, p));
          if (F.v(0x2c, vb(m, p), 0x1a4, F.c(0x28, 0x007ce5c0, vb(m, y))) & 0xff) return true;
        }
      }
      g.edi = a & 0x200;
      if (a & 0x200) {                                                       // untested
        const d = F.c(0x2c, 0x004c4610, con, u32(E - 0x14));
        m.w32(u32(E - 4), 0);
        const e = F.c(0x2c, 0x009761a0, d, 0xa0);
        const y = m.u16(u32(e + 6));
        m.w16(u32(E + 0x14), m.u16(u32(e + 4)));
        m.w32(u32(E + 0x10), DATE_VT);
        m.w16(u32(E + 0x16), y);
        if (F.c(0x2c, 0x00461390, TODAY, u32(E + 0x10)) & 0xff) return true;
      }
      return false;
    };
    const r = no() ? 1 : 0;
    off();
    return r;
  });

  // 0062ccd0 (thiscall; a player, his contract, his club, a flag; ret
  // 0x10; al): the bit 0x20000000: the club's byte +0xa2 well above what a
  // man of his +0x170 minds sets it by chance (with the flag: only 1 when
  // it may); a low one clears it
  def(0x0062ccd0, 4, 'u8', (R, t, p, con, club, ask) => {
    const F = frame(R), { m, g } = F;
    p = u32(p); con = u32(con); club = u32(club);
    F.sv(4, 'ebx'); F.sv(8, 'esi');
    g.esi = p;
    F.sv(0xc, 'edi');
    const f = s => F.b(0x10, p, s);
    const k = f(0x170) === 0x14 ? 0xa : f(0x170) === 0x14 ? 7 : f(0x170) > 0xf ? 5 : f(0x170) > 0xa ? 3 : f(0x170) > 5 ? 1 : 0;
    g.ebx = con;
    const top = () => m.i8(u32(club + 0xa2));
    if ((m.u32(u32(con + 0x28)) & 0x20000000) === 0) {
      g.edi = u32(k);
      if (top() <= k + 7) return 0;
      if (f(0x164) <= 0xa) { h('cda5'); return 0; }
      if (f(0x174) >= 0xf - k) { h('cdcc'); return 0; }
      if ((ask & 0xff) !== 0) { h('ce10'); return 1; }                       // untested
      if (F.rnd(0x14, f(0x170) + 1 + k) !== 0) { h('ce00'); return 0; }
      h('ce02');
      F.c(0x18, 0x00764ef0, con, 0x20000000, 0);
      return 1;
    }
    g.edi = club;
    if (club !== 0 && top() >= 3) {
      if (top() >= k + 7) { h('ce35'); return 0; }
      const x = g.esi = u32(f(0x170));
      const r = F.rnd(0x14, top() + 1);
      g.edi = u32(r);
      if (F.rnd(0x14, x) <= r) { h('ce70'); return 0; }
    }
    h('ce72');
    F.c(0x18, 0x007630c0, con, 0x20000000, 0);
    return 0;
  });

  // 0063c7f0 (thiscall; a player, his contract, the club's group, a flag,
  // another; ret 0x14; al): the bit 0x800000 (a club in money trouble).
  // With the first flag it may be set: the club's worth to him against a
  // die (the second flag: asked only); without, it is cleared, and the bit
  // 0x40000 of the high dword.
  def(0x0063c7f0, 5, 'u8', (R, t, p, con, grp, on, ask) => {
    const F = frame(R), { m, E, g } = F;
    t = u32(t); p = u32(p); con = u32(con); grp = u32(grp);
    F.sv(0xc, 'ebx'); F.sv(0x10, 'ebp'); F.sv(0x14, 'esi'); F.sv(0x18, 'edi');
    g.ebx = t;
    m.w32(u32(E - 4), t);
    const news = F.c(0x20, REG, null, m.u8(0x00d0d315));
    m.w32(u32(E - 8), news);
    g.edi = con; g.ebp = grp; g.esi = p;
    if (con === 0 || grp === 0 || p === 0) return 0;               // never
    const f = (s, ...x) => F.b(0x1c + 4 * x.length, p, s, ...x);
    const lowBit = () => (m.u32(u32(con + 0x28)) & 0x800000) !== 0;
    const highBit = () => (m.u32(u32(con + 0x2c)) & 0x40000) !== 0;
    const clear = () => {
      if (highBit()) F.c(0x24, 0x007630c0, con, 0, 0x40000);
      if (lowBit()) F.c(0x24, 0x007630c0, con, 0x800000, 0);
    };
    if ((on & 0xff) === 0) {
      if ((ask & 0xff) !== 0) return 0;                            // untested
      if (!lowBit() && !highBit()) { h('cb2f'); return 0; }
      if (F.c(0x30, 0x00634ca0, t, p, con, grp, 0x0600103b, 0x40) & 0xff) {
        h('cb48');
        F.c(0x30, 0x00634ca0, t, p, con, grp, 0x39, 0);
        clear();
      } else {
        h('cb92');                                                 // untested
        const club = () => F.c(0x1c, 0x0074d2e0, grp);
        if (club() === 0 || m.u32(u32(club() + 0xd0)) === 0) return 0;
        if ((F.v(0x1c, m.u32(u32(club() + 0xd0)), 0x1c) & 0xff) === 1) return 0;
        clear();
        F.c(0x20, 0x0052c560, con, 5);
      }
      F.c(0x30, 0x00634aa0, t, p, grp, 0x800000, 0, 0);
      return 0;
    }
    if (lowBit()) { h('c84d'); return 0; }
    if ((ask & 0xff) === 0 && f(0x164) < 0x14 && f(0x16c) > 5 && (F.c(0x24, 0x0062f880, t, p, con) & 0xff) === 0) { h('c894'); return 0; }
    if (F.c(0x30, 0x00634ca0, t, p, con, grp, 0x0600103b, 0) & 0xff) { h('c8ad'); return 0; }
    let x = 0xa;
    const set = v => { x = i8(v); g.ebx = lo(g.ebx, x); };
    set(0xa);
    if (f(0x28, 0) < 0x15) { h('c8ce'); set(0xf); }
    else if (f(0x28, 0) < 0x18) { h('c8e9'); set(0xd); }
    else if (f(0x28, 0) > 0x20) { h('c904'); set(0xb); }
    if (f(0x170) < 0xa && i16(F.c(0x24, 0x00762880, con, TODAY, 0)) < 0xb4) { h('c932'); set(x + 5); }
    const first = () => {          // the club's man of 0074f5b0, as his base
      const q = F.c(0x20, 0x0074f5b0, grp, 1);
      return q === 0 ? 0 : vb(m, q);
    };
    const any = () => F.c(0x20, 0x0074f5b0, grp, 1) !== 0;
    if (f(0x164) > 0xf) {
      h('c952');
      set(x + 0x15 - f(0x16c));
      if (any() && f(0x1a4, first())) { h('c99e'); set(x + 0x14 - f(0x174)); }
    }
    if (any() && f(0x1a8, first())) {
      h('c9fd');
      const y = f(0x16c);
      m.w32(u32(E + 0x10), y);
      set(x + ftol(y * f64(m, 0x00bf3388)));
    }
    if (i16(F.v(0x1c, p, 0x10)) > 0x1676 && f(0x164) < 0xa) { h('ca4c'); set(x - 3); }
    set(x - f(0x170));
    if ((ask & 0xff) !== 0) { h('ca6e'); return x > 0xf ? 1 : 0; }           // untested
    const r = F.rnd(0x20, 0x19);
    m.w32(u32(E + 0x14), r);
    if (F.rnd(0x20, x) <= r) { h('caa5'); return 0; }
    if (F.rnd(0x20, f(0x16c)) !== 0) { h('cacd'); return 0; }
    h('cad3');                                                     // untested
    const who = F.c(0x2c, 0x007ce5c0, vb(m, p));
    F.c(0x30, 0x00621f90, news, who, grp, 0x27, 0xd, 0);
    F.c(0x24, 0x00764ef0, con, 0x800000, 0);
    F.c(0x30, 0x00634aa0, t, p, grp, 0x800000, 0, 1);
    return 0;
  });

  // 0063cc30 (thiscall; a player, his contract, the club's group, a number
  // (places above or below what was hoped for), a flag, another; ret 0x18;
  // al): the bit 0x40000000 (the league position). With the first flag it
  // may be set (the second: asked only), without it is cleared.
  def(0x0063cc30, 6, 'u8', (R, t, p, con, grp, n, on, ask) => {
    const F = frame(R), { m, E, g } = F;
    t = u32(t); p = u32(p); con = u32(con); grp = u32(grp); n = i32(n);
    F.sv(8, 'ebx'); F.sv(0xc, 'ebp'); F.sv(0x10, 'esi'); F.sv(0x14, 'edi');
    g.ebp = t;
    m.w32(u32(E - 4), t);
    F.c(0x1c, REG, null, m.u8(0x00d0d315));
    g.edi = con; g.ebx = grp; g.esi = p;
    if (con === 0 || grp === 0 || p === 0) return 0;               // never
    const f = (s, ...x) => F.b(0x18 + 4 * x.length, p, s, ...x);
    const has = (m.u32(u32(con + 0x28)) & 0x40000000) !== 0;
    if ((on & 0xff) === 0) {                                       // untested
      if ((ask & 0xff) !== 0 || !has) return 0;
      h('ce9b');
      F.c(0x20, 0x007630c0, con, 0x40000000, 0);
      F.c(0x1c, 0x0052c560, con, 5);
      F.c(0x2c, 0x00634aa0, t, p, grp, 0x40000000, 0, 0);
      return 1;
    }
    if (has) { h('cc80'); return 0; }
    if ((ask & 0xff) === 0 && n > -6) {
      const b = g.ebx = vb(m, p);
      const x = i8(F.v(0x18, b, 0x16c));
      m.w32(u32(E + 0x14), x);
      if (x + i8(F.v(0x18, b, 0x174)) > 0xa && (F.c(0x20, 0x0062f880, t, p, con) & 0xff) === 0) { h('cce1'); return 0; }
      g.ebx = grp;
    }
    if (F.c(0x2c, 0x00634ca0, t, p, con, grp, 0x0200103b, 0x10) & 0xff) { h('cd01'); return 0; }
    const pro = f(0x174); g.ebx = lo(g.ebx, pro);
    const amb = f(0x16c); m.w8(u32(E + 0x14), amb);
    const loy = f(0x164); m.w8(u32(E + 4), loy);
    f(0x17c);
    let s = pro + amb;
    g.edi = u32(amb); g.ebp = u32(s);
    if (s > 0x23) { h('cd6f'); return 0; }
    if ((ask & 0xff) === 0) {
      const r = F.rnd(0x1c, 6);
      s = i32(s + n); g.ebp = u32(s);
      if (s > r + 0x14) { h('cd8b'); return 0; }
    }
    if (i32(F.v(0x1c, vb(m, p), 0x1cc, 1)) < (amb * 3 + 0x2d) * 2) { h('cdb2'); return 0; }
    if (f(0x28, 0) < 0x15) { h('cdcc'); return 0; }
    if (i16(F.v(0x18, p, 0x10)) < 0xea6) { h('cddd'); return 0; }
    let x = 2;
    if (pro > 0xa) { h('cde8'); x = pro - 8; g.ebx = lo(g.ebx, x); }
    if (loy < 6) { h('cdf6'); x += 6 - loy; }
    x = i8(i8(x) / 2);
    if (x > 0) x = -x;
    else h('ce06');                                                // untested
    g.ebx = lo(g.ebx, ask);
    if ((ask & 0xff) !== 0) x = x <= -8 ? x + 3 : x <= -5 ? x + 2 : x <= -3 ? x + 1 : x;   // untested
    if (n >= x) { h('ce31'); return 0; }
    if (F.rnd(0x1c, 0x64) !== 0) { h('ce45'); return 0; }
    if ((ask & 0xff) !== 0) return 1;                              // untested
    h('ce53');                                                     // untested
    g.edi = con;
    F.c(0x1c, 0x0052c560, con, u32(-5));
    F.c(0x20, 0x00764ef0, con, 0x40000000, 0);
    F.c(0x2c, 0x00634aa0, m.u32(u32(E - 4)), p, grp, 0x40000000, 0, 1);
    return 1;
  });

  // 006357b0 (thiscall; a player, his contract, the club's group, a
  // number, a flag; ret 0x14; al dropped by its caller 00644a3a): the bit
  // 0x20000 of the high dword: a manager of standing whose club falls
  // short (number below -2) tells a player of standing; without the flag
  // it is cleared when the bit 0x40000000 is there and the number not
  // below 0
  def(0x006357b0, 5, 'u8', (R, t, p, con, grp, n, on) => {
    const F = frame(R), { m, E, g } = F;
    t = u32(t); p = u32(p); con = u32(con); grp = u32(grp); n = i32(n);
    F.sv(0xc, 'ebx'); F.sv(0x10, 'esi'); F.sv(0x14, 'edi');
    m.w32(u32(E - 4), t);
    const news = F.c(0x1c, REG, null, m.u8(0x00d0d315));
    m.w32(u32(E - 8), news);
    g.edi = con; g.ebx = grp; g.esi = p;
    if (con === 0 || grp === 0 || p === 0) return 0;               // never
    F.sv(0x18, 'ebp');
    const club = g.ebp = F.v(0x1c, vb(m, p), 0x98);
    if (club === 0) return 0;                                      // untested
    const f = s => F.b(0x1c, p, s);
    const man = () => F.c(0x1c, 0x00753030, club);
    const st = () => i8(F.v(0x1c, con, 0x20));
    const says = kind => {
      const who = F.c(0x2c, 0x007ce5c0, vb(m, p));
      F.c(0x30, 0x00621f90, news, who, grp, kind, 0x13, 0);
    };
    if ((on & 0xff) === 0) {
      if ((m.u32(u32(con + 0x28)) & 0x40000000) === 0) return 0;
      if (n < 0) return 0;                                         // untested
      h('5a0d');                                                   // untested
      says(0x28);
      F.c(0x24, 0x007630c0, con, 0, 0x20000);
      F.c(0x20, 0x0052c560, con, 5);
    } else {
      if (m.u32(u32(con + 0x2c)) & 0x20000) { h('5807'); return 0; }
      if (man() === 0) { h('5817'); return 0; }
      if (i32(F.v(0x20, vb(m, man()), 0x1cc, 1)) <= 0x64) { h('583a'); return 0; }
      if (n >= -2) { h('5847'); return 0; }                        // untested
      if (i32(F.v(0x20, vb(m, p), 0x1cc, 1)) <= 0x1e) { h('5868'); return 0; }
      if (F.v(0x1c, p, 0x68) & 0xff) { h('5877'); return 0; }      // untested
      if (st() !== 1 && st() !== 2 && st() !== 3) { h('58bb'); return 0; }
      const q = man();
      if (F.b(0x20, p, 0x1a8, q === 0 ? 0 : vb(m, q))) { h('58ef'); return 0; }
      if (f(0x16c) === 0) return 0;                                // untested
      const top = m.i8(u32(club + 0xa2));
      g.ebx = lo(g.ebx, top);
      if (f(0x16c) >= top + 5) { h('5939'); return 0; }
      if (f(0x16c) + n >= 6) { h('595d'); return 0; }
      if (f(0x164) + top <= 0xf) { h('5985'); return 0; }          // untested
      h('598b');                                                   // untested
      const known = st() === 1 || st() === 2;
      g.ebx = grp;
      if (known) {
        const x = m.i16(u32(grp + 0x48));
        g.ebp = lo16(g.ebp, x);
        if (i16(F.v(0x1c, p, 0x10)) > x - 0x2ee) { h('59b9'); says(0x27); }
      }
      F.c(0x24, 0x00764ef0, con, 0, 0x20000);
      F.c(0x20, 0x0052c560, con, u32(-0xf));
    }
    F.c(0x30, 0x00634aa0, m.u32(u32(E - 4)), p, grp, 0, 0x20000, on & 0xff ? 1 : 0);
    return 0;
  });

  // 00644440 (thiscall on the morale manager): the clubs from its +0x10 up
  // to +0x14 (then 00635740 moves the slice on). A club with a name, a
  // first group and a standing above 0x3e8 gives a set of flags:
  //   1  its finances' vf 0x1c is 1
  //   2, 4  its place in its league (007c3e50) well below or near what the
  //      club table hoped for; the difference is kept in the club's +0x110
  //   8  its byte +0xa2 is above 7
  // and with any of them each player of the group has the moods on the
  // manager (0x40, 0x2000), the assistant (0x1000), the grounds
  // (0062ccd0), the money (0063c7f0), the place (0063cc30, 006357b0) seen
  // to. Two empty lists at E-0x208 and E-0x21c would give news at the end
  // of each club: nothing in the function ever adds to them (their counts
  // E-0x200 and E-0x214 are only cleared), so 00644a6c..00644ba1 and
  // 00644bad..00644c9a cannot run.
  def(0x00644440, 0, 'u32', (R, t) => {
    const F = frame(R), { m, E, g } = F;
    t = u32(t);
    const off = seh(R, E, 0x00a68c7c);
    const L = o => u32(E - o);
    F.sv(0x230, 'ebx');
    const all = g.ebx = m.u32(0x00d54edc);
    F.sv(0x234, 'ebp'); F.sv(0x238, 'esi'); F.sv(0x23c, 'edi');
    g.edi = t; g.esi = 0;
    m.w32(L(0x220), t);
    m.w8(L(0x229), 0);
    m.w32(L(0x1e4), all);
    m.w32(L(0x1e0), m.u32(u32(m.u32(all) + 8)));
    const tab = F.c(0x244, REG, null, m.u8(0x00d0d314));
    m.w32(L(0x1e8), tab);
    m.w32(L(0x1fc), 0);
    m.w32(L(0x208), 0x00ab6028); m.w32(L(0x204), 0); m.w8(L(0x200), 0);
    m.w32(L(4), 0);
    m.w32(L(0x21c), 0x00ab6028); m.w32(L(0x218), 0); m.w8(L(0x214), 0);
    let i = m.i32(u32(t + 0x10));
    m.w8(L(4), 1);
    g.ebp = u32(i);
    m.w32(L(0x1f0), i);
    const FL = L(0x228), PL = L(0x1f4), P2 = L(0x210), TMP = L(0x1ec);
    // what the player's moods on one person of the club become: `far` is
    // his vf 0x1cc against his own +0x174 bytes
    const player = (k, club, grp) => {
      const it = F.v(0x244, u32(grp + 0x5c), 0x24, u32(k));
      if (it === 0) return;                                        // untested
      const p = g.esi = F.c(0x240, 0x00722050, vb(m, it));
      if (p === 0) return;                                         // untested
      const con = g.edi = F.v(0x244, vb(m, p), 0xe4, grp);
      if (con === 0) return;                                       // untested
      const f = (s, ...x) => F.b(0x240 + 4 * x.length, p, s, ...x);
      const far = () => i32(F.v(0x244, vb(m, p), 0x1cc, 0));
      if (f(0x1ac, club)) {
        h('46a7');
        g.ebp = vb(m, p);
        m.w32(P2, vb(m, p));
        const a = f(0x174); m.w32(PL, a);
        const b = a * f(0x174) + 0x2d; m.w32(PL, b);
        if (far() > b) {
          h('4706');
          const x = f(0x16c); m.w32(P2, x);
          if (F.rnd(0x244, x + f(0x174) + 0xa) === 0) { h('474f'); F.c(0x248, 0x00764ef0, con, 0x40, 0); }
        }
      }
      const man = () => F.c(0x240, 0x00753030, club);
      if (man() !== 0 && f(0x1a4, vb(m, man()))) {
        h('4798');
        g.ebp = g.ebx = vb(m, p);
        const a = f(0x174); m.w32(P2, a);
        const b = a * f(0x174) + 0x1e; m.w32(P2, b);
        if (far() > b) {
          h('47f1');
          const x = f(0x174); g.ebp = u32(x);
          if (F.rnd(0x244, f(0x16c) + x + 5) === 0) { h('4831'); F.c(0x248, 0x00764ef0, con, 0x2000, 0); }
        }
      } else F.c(0x248, 0x007630c0, con, 0x2000, 0);
      g.ebx = grp;
      const ass = () => F.c(0x240, 0x0074f6c0, grp);
      if (ass() !== 0 && f(0x1a4, vb(m, ass()))) {
        h('4893');
        g.ebp = vb(m, p);
        const b = (f(0x174) + 3) * 10; g.ebx = u32(b);
        if (far() > b) {
          h('48cc');
          const x = f(0x16c); g.ebx = u32(x);
          if (F.rnd(0x244, x + f(0x174) + 5) === 0) { h('490b'); F.c(0x248, 0x00764ef0, con, 0x1000, 0); }
        }
      } else F.c(0x248, 0x007630c0, con, 0x1000, 0);
      g.ebx = t;
      const fl = m.u32(FL), n = m.i8(L(0x229));
      if (fl & 8) { h('4933'); F.c(0x250, 0x0062ccd0, t, p, con, club, 0); }
      if (fl & 1) { h('494a'); F.c(0x254, 0x0063c7f0, t, p, con, grp, 1, 0); }
      else {
        m.w32(P2, m.u32(u32(con + 0x28)));
        if (m.u32(u32(con + 0x2c)) & 0x40000) { h('4973'); F.c(0x248, 0x007630c0, con, 0, 0x40000); }   // untested
        m.w32(L(0x20c), m.u32(u32(con + 0x2c)));
        if (m.u32(u32(con + 0x28)) & 0x800000) { h('4996'); F.c(0x248, 0x007630c0, con, 0x800000, 0); }
      }
      if (fl & 2) {
        h('49ab');
        g.ebp = u32(n);
        F.c(0x258, 0x0063cc30, t, p, con, grp, u32(n), 1, 0);
        F.c(0x254, 0x006357b0, t, p, con, grp, u32(n), 1);
      } else if (fl & 4) {
        h('49d3');
        F.c(0x244, REG, null, m.u8(0x00d0d315));
        m.w32(L(0x20c), m.u32(u32(con + 0x2c)));
        if (m.u32(u32(con + 0x28)) & 0x40000000) {
          h('49f9');
          F.c(0x248, 0x007630c0, con, 0x40000000, 0);
          F.c(0x244, 0x0052c560, con, 5);
          F.c(0x254, 0x00634aa0, t, p, grp, 0x40000000, 0, 0);
        }
        F.c(0x254, 0x006357b0, t, p, con, grp, u32(n), 0);
      }
    };
    const one = () => {
      const lst = m.u32(all);
      g.esi = tab;
      if (i >= m.i32(u32(lst + 8))) { h('45fc'); g.ebx = 0; return; }        // never: the slice ends at the count
      const club = g.ebx = F.v(0x244, lst, 0x24, u32(i));
      m.w32(L(0x1f8), club);
      if (club === 0) return;                                      // untested
      if (i16(F.c(0x240, 0x00754570, club)) <= 0x3e8) { h('450a'); return; }
      if (m.i8(u32(club + 0x60)) <= 0) { h('4515'); return; }
      const grp = g.edi = F.v(0x244, u32(club + 0x58), 0x24, 0);
      m.w32(L(0x224), grp);
      if (grp === 0) return;                                       // untested
      if (tab !== 0) m.w32(L(0x1fc), F.c(0x244, 0x00612b10, tab, club));
      m.w32(FL, 0);
      const fin = m.u32(u32(club + 0xd0));
      if (fin !== 0 && (F.v(0x240, fin, 0x1c) & 0xff) === 1) { h('455f'); m.w32(FL, 1); }
      const rec = m.u32(L(0x1fc));
      if (rec !== 0) {
        const lg = g.esi = F.v(0x240, club, 0x34);
        if (lg === 0) { h('457e'); return; }
        if ((F.v(0x244, lg, 0x1c, 1) & 0xff) === 0) { h('458f'); return; }
        const x = F.v(0x244, lg, 0x110, grp);
        if (x === 0) { h('45a2'); return; }                        // untested
        const pos = F.c(0x248, 0x007c3e50, x, grp, 0);
        if (pos === 0) { h('45b4'); return; }                      // untested
        if (m.i8(u32(pos + 0xa)) < 8) { h('45c0'); m.w8(u32(club + 0x110), 0); m.w32(FL, 4); }
        const d = i8(m.u8(u32(rec + 4)) - m.u8(u32(pos + 9)));
        m.w8(L(0x229), d);
        if (m.u32(FL) === 0) {
          m.w8(u32(club + 0x110), d);
          if (d < -5) { h('45f2'); m.w32(FL, 2); }
          else if (d >= -2) { h('4608'); m.w32(FL, 4); }
        }
        if (m.i8(u32(club + 0xa2)) > 7) { h('4619'); m.w32(FL, m.u32(FL) | 8); }
      }
      if (m.u32(FL) === 0) { h('4624'); return; }
      m.w32(TMP, 0);
      const cnt = () => m.i16(u32(grp + 0x64));
      if (cnt() <= 0) return;                                      // untested
      for (let k = 0; ;) {
        player(k, club, grp);
        g.edi = grp; g.ebx = club;
        k++;
        m.w32(TMP, k);
        if (!(k < cnt())) break;
      }
      g.ebp = u32(i);
    };
    if (i < m.i32(u32(t + 0x14))) {
      do {
        one();
        i++;
        g.edi = t; g.ebp = u32(i);
        m.w32(L(0x1f0), i);
      } while (i < m.i32(u32(t + 0x14)));
      g.esi = 0;
    } else h('44d0');                                              // untested
    F.c(0x244, 0x00635740, t, m.u32(L(0x1e0)));
    m.w32(L(0x21c), 0x00ab6028);
    m.w32(L(0x208), 0x00ab6028);
    m.w8(L(0x214), 0);
    off();
    return 0;
  });

  // ---- 00645440: a slice of the people, one contract at a time ------------------

  const NEWS = 0x00d0d315;              // key byte of the news object
  // a function's calls at its full depth `base` (esp E-base without
  // arguments): c(), v() on the player's virtual base, f() its signed low
  // byte, pv() on the player himself
  function deep(F, base, p) {
    const m = F.m;
    const K = {
      c(addr, ecx, ...a) { return F.c(base + 4 * a.length, addr, ecx, ...a); },
      // a callee that returns in st(0)
      c2f(addr, ecx, ...a) { return withRegs(F.R, F.g, () => at(F.R, u32(F.E - base - 4 * a.length), addr, ecx, ...a)); },
      al(addr, ecx, ...a) { return K.c(addr, ecx, ...a) & 0xff; },
      ov(obj, slot, ...a) { return F.v(base + 4 * a.length, obj, slot, ...a); },
      v(slot, ...a) { return F.v(base + 4 * a.length, vb(m, p), slot, ...a); },
      f(slot, ...a) { return i8(K.v(slot, ...a)); },
      pv(slot, ...a) { return F.v(base + 4 * a.length, p, slot, ...a); },
      rnd(n) { return F.rnd(base + 4, n); },
      reg(key) { return F.c(base + 4, REG, null, m.u8(key)); },
      who() { return F.c(base, 0x007ce5c0, vb(m, p)); },
      // the player's event `kind` (0x27 a mood begins, 0x28 it ends)
      says(news, grp, kind, what) {
        const who = F.c(base + 0x10, 0x007ce5c0, vb(m, p));
        F.c(base + 0x14, 0x00621f90, news, who, grp, kind, what, 0);
      },
      no(t, con, grp, a, b) { return K.al(0x00634ca0, t, p, con, grp, a, b) !== 0; },
      felt(t, con) { return K.al(0x0062f880, t, p, con) !== 0; },
      log(t, grp, a, b, on) { K.c(0x00634aa0, t, p, grp, a, b, on); },
      set(con, a, b) { K.c(0x00764ef0, con, a, b); },
      clear(con, a, b) { K.c(0x007630c0, con, a, b); },
      mood(con, n) { K.c(0x0052c560, con, u32(n)); },
      // the list at +0x80 of the player's second virtual base
      asked(a, b, grp) { return i16(K.c(0x0075ed90, vb(m, p, 8), a, b, grp)); },
      drop(kind, grp) { K.c(0x0075ee00, vb(m, p, 8), kind, grp); },
      club(grp) { return K.c(0x0074d2e0, grp); },
      // the same with v pushed first (an argument of the call it is for)
      clubUnder(v, grp) { m.w32(u32(F.E - base), v); return F.c(base + 4, 0x0074d2e0, grp); },
      nat(grp) { return K.c(0x0074d2f0, grp); },
      days() { return i32(K.v(0x1cc, 1)); },
    };
    return K;
  }

  // 0076ae90, 0076ae50, 0076adf0 (thiscall on a player; a change; ret 4):
  // his words +0x12, +0xe, +0x10 within 1 .. 10000 (the last one after a
  // virtual call whose result is dropped)
  for (const [addr, off] of [[0x0076ae90, 0x12], [0x0076ae50, 0xe], [0x0076adf0, 0x10]]) {
    def(addr, 1, 'u32', (R, t, d) => {
      const m = R.m;
      t = u32(t);
      if (off === 0x10) {
        const F = frame(R);
        F.sv(4, 'esi');
        F.g.esi = t;
        F.v(8, vb(m, t), 8);
      }
      const a = u32(t + off), x = i16(m.u16(a) + d);
      const y = x < 1 ? 1 : x > 0x2710 ? 0x2710 : x;
      m.w16(a, y);
      return u32(y);
    });
  }

  // 0079ab20 (thiscall on a list; a kind, a group; ret 8; al): the index of
  // the entry with them, -1 when none
  def(0x0079ab20, 2, 'u8', (R, t, kind, grp) => {
    const F = frame(R), { m, E, g } = F;
    t = u32(t); grp = u32(grp);
    F.sv(8, 'ebx'); F.sv(0xc, 'esi');
    g.esi = t;
    F.sv(0x10, 'edi');
    m.w32(u32(E - 4), t);                // push ecx: the slot of the index byte
    m.w8(u32(E - 4), 0);
    let i = 0;
    if (m.i8(u32(t + 8)) <= 0) return 0xff;
    g.edi = grp;
    do {
      h('ab37');
      g.ebx = lo(g.ebx, i);
      const e = F.v(0x18, t, 0x1c, m.u32(u32(E - 4)));
      if (m.u32(u32(e + 4)) === grp && m.u8(e) === (kind & 0xff)) { h('ab66'); return i & 0xff; }
      i = i8(i + 1);
      m.w8(u32(E - 4), i);
    } while (i < m.i8(u32(t + 8)));
    return 0xff;
  });
  // 0079b310 (thiscall on that list; mood bits, a high dword not read, a
  // group; ret 0xc; ax): what he has already asked for in their place
  def(0x0079b310, 3, 'u16', (R, t, a, b, grp) => {
    const F = frame(R), { g } = F;
    t = u32(t); a = u32(a); grp = u32(grp);
    F.sv(4, 'ebx'); g.ebx = grp;
    F.sv(8, 'esi'); g.esi = a;
    F.sv(0xc, 'edi'); g.edi = t;
    const has = kind => i8(F.c(0x18, 0x0079ab20, t, kind, grp)) !== -1;
    if (a & 0x101) {
      if (has(0x3c)) { h('b346'); return 4; }
      if (has(0x40)) { h('b35e'); return 1; }                      // untested
    }
    if (a & 2) {
      if (has(0x3d)) { h('b381'); return 0x10; }
      if (has(0x3e)) { h('b399'); return 0x20; }
      if (has(0x41)) { h('b3b1'); return 8; }                      // untested
    }
    if ((a & 4) === 0) {
      g.esi = a & 0x10;
      if ((a & 0x10) === 0) return 0;
    }
    if (has(0x3f)) { h('b3dd'); return 0x80; }
    if (has(0x42)) { h('b3f5'); return 0x40; }                     // untested
    return 0;
  });
  def(0x0075ed90, 3, 'u16', (R, t, a, b, grp) => {
    const m = R.m, x = m.u32(u32(u32(t) + 0x80));
    return x === 0 ? 0 : at(R, u32(R.sp - 0x10), 0x0079b310, x, a, b, grp);
  });
  // 0079b410 (that list; a kind, a group; ret 8): the entry removed
  def(0x0079b410, 2, null, (R, t, kind, grp) => {
    const F = frame(R), { m, E, g } = F;
    t = u32(t);
    F.sv(4, 'esi'); g.esi = t;
    const i = i8(F.c(0x10, 0x0079ab20, t, kind, grp));
    m.w8(u32(E + 8), i);
    if (i < 0) return 0;
    h('b42c');
    F.v(0x14, t, 0x10, m.u32(u32(E + 8)), 1, 1);
    return 0;
  });
  def(0x0075ee00, 2, 'u8', (R, t, kind, grp) => {
    const x = R.m.u32(u32(u32(t) + 0x80));
    if (x === 0) return 0;
    at(R, u32(R.sp - 0xc), 0x0079b410, x, kind, grp);
    return 1;
  });

  // 007a72c0 (thiscall on a season; a date by value; ret 8; al): after its
  // first day and before its last
  def(0x007a72c0, 2, 'u8', (R, t, vt, w) => {
    const F = frame(R), { m, E, g } = F;
    t = u32(t);
    const day = m.i16(u32(E + 8)), year = m.u16(u32(E + 0xa));
    F.sv(0xc, 'ebx'); F.sv(0x10, 'esi'); F.sv(0x14, 'edi');
    g.esi = t;
    m.w32(u32(E - 8), 0);
    const a = F.c(0x1c, 0x004028a0, t, u32(E - 8));
    const y = m.u16(u32(a + 6));
    g.edi = lo16(g.edi, year); g.ebx = m.u32(u32(E + 8));
    if (year < y || (year === y && day <= m.i16(u32(a + 4)))) { h('7326:1'); return 0; }
    const b = F.c(0x1c, 0x004028d0, t, u32(E + 4));
    const z = m.u16(u32(b + 6));
    if (year < z) { h('731b'); return 1; }
    if (year > z || day >= m.i16(u32(b + 4))) { h('7326:2'); return 0; }
    return 1;
  });
  // 007a7460 (thiscall on a player; al): is his nation's league season on
  // (1 as well without a club, a nation or a season)
  def(0x007a7460, 0, 'u8', (R, t) => {
    const F = frame(R), { m, E, g } = F;
    t = u32(t);
    const off = seh(R, E, 0x00a78998);
    m.w32(u32(E - 0x10), t);
    F.sv(0x14, 'esi');
    g.esi = t;
    const grp = o => F.v(o, vb(m, t), 0x90);
    const season = () => {
      if (grp(0x18) === 0) { h('7556'); return 1; }                // untested
      const n = F.c(0x18, 0x0074d2f0, grp(0x18));
      if (n === 0) { h('7556'); return 1; }                        // untested
      if (F.v(0x1c, F.c(0x18, 0x0074d2f0, grp(0x18)), 0x20, 1) === 0) { h('7556:s'); return 1; }
      const a = u32(E - 0x1c);
      m.w32(a, DATE_VT);
      m.w16(u32(a + 4), m.u16(DAY));
      m.w32(u32(E - 0x10), a);
      m.w16(u32(a + 6), m.u16(DAY + 2));
      m.w32(u32(E - 4), 0);
      const q = F.c(0x20, 0x0074d2f0, grp(0x20));
      m.w32(u32(E - 4), 0xffffffff);
      const s = F.v(0x24, q, 0x20, 1);
      return F.c(0x20, 0x007a72c0, s, m.u32(a), m.u32(u32(a + 4))) & 0xff;
    };
    const r = season();
    off();
    return r;
  });

  // 006398a0 (thiscall; a player, his contract, the group; ret 0xc; al):
  // may he come to think his club too small. A contract with the bit 1 set
  // already gives 1.
  def(0x006398a0, 3, 'u8', (R, t, p, con, grp) => {
    const F = frame(R), { m, E, g } = F;
    t = u32(t); p = u32(p); con = u32(con); grp = u32(grp);
    F.sv(4, 'ebx'); F.sv(8, 'ebp'); F.sv(0xc, 'esi'); F.sv(0x10, 'edi');
    Object.assign(g, { edi: con, ebx: t, ebp: grp, esi: p });
    if (con === 0 || grp === 0 || p === 0) return 0;               // never
    if (m.u32(u32(con + 0x28)) & 1) { h('9ae5'); return 1; }
    const K = deep(F, 0x14, p), f = K.f;
    if (f(0x16c) === 0x14 && f(0x174) > 0xe) return 0;             // untested
    if (f(0x164) < 0xa && f(0x174) > 0xf) { h('9937'); return 0; }
    if (K.asked(1, 0, grp) !== 0) { h('995c'); return 0; }
    if (K.no(t, con, grp, 0x14801bfb, 2)) { h('9978'); return 0; }
    if (i16(K.pv(0x10)) < 0x6d6 && f(0x28, 0) > 0x16) { h('999a'); return 0; }
    if (i16(K.pv(0x10)) < 0x1c52 && f(0x16c) === 0x14) { h('99c3'); return 0; }
    if (i8(K.pv(0x19c)) < 0x23) { h('99d5'); return 0; }
    const rep = m.i16(u32(grp + 0x48));
    g.ebx = lo16(g.ebx, rep);
    g.edi = vb(m, p);
    const loy = f(0x164);
    m.w32(u32(E + 0xc), loy);
    let x = i8(F.v(0x14, g.edi, 0x16c)) - loy;
    x = x * 0x19 + rep;
    g.edi = u32(x);
    if (i16(K.pv(0x10)) + 0x4e2 > x) { h('9a1f'); return 0; }
    if (rep > 0x1c52) { h('9a2a'); return 0; }
    const b = g.ebx = g.ebp = vb(m, p);
    x = f(0x16c);
    g.edi = u32(x);
    x += i8(F.v(0x14, b, 0x174));
    x = x * 10 + 0x16d;
    g.edi = u32(x);
    if (i32(F.v(0x18, b, 0x1cc, 0)) < x && (m.u32(u32(con + 0x28)) | m.u32(u32(con + 0x2c))) === 0) { h('9a9a'); return 0; }
    if (f(0x28, 0) < 0x17) return i16(K.pv(0x10)) >= 0xcb2 ? 1 : 0;
    h('9acd');
    return i16(K.pv(0x10)) >= 0xabe && i16(K.pv(0xc)) >= 0x4e2 ? 1 : 0;
  });

  // what a wanted man (his vf 0x68, a number of admirers or days; 0 none)
  // adds: a base 1 .. 7 (squared in 00639af0 only) times the gap between the other club's
  // nation (vf `slot`, its word `word`) and his own, a tenth of it and at
  // least 5
  function wanted(K, m, F, E, grp, slot, word, labels, squared) {
    const { g } = F;
    let k;
    if ((K.v(0x68) & 0xff) < 5) k = K.v(0x68) & 0xff;
    else if ((K.v(0x68) & 0xff) < 0xa) k = 5;
    else k = (K.v(0x68) & 0xff) < 0x19 ? 6 : 7;
    g.edi = k;
    if (k === 0 || K.v(slot) === 0) return null;
    h(labels[0]);
    const other = K.v(slot);
    if (word === 0x48) g.ebx = grp;
    const gap = i32((m.i16(u32(other + word)) - m.i16(u32(grp + 0x48))) / 10);
    const once = Math.imul(i16(gap) < 5 ? 5 : gap, k);
    return squared ? i32(Math.imul(once, k)) : once;
  }

  // 00639af0 (thiscall; a player, his contract, the group, a float, a flag;
  // ret 0x14; al): the bit 1 (his club is too small for him). When not set:
  // his worth (vf 0x10) with what his nature, age, mood and admirers make
  // of it against the club's standing; with the flag only asked. When set:
  // what ends it.
  def(0x00639af0, 5, 'u8', (R, t, p, con, grp, fl, ask) => {
    const F = frame(R), { m, E, g } = F;
    t = u32(t); p = u32(p); con = u32(con); grp = u32(grp);
    const off = seh(R, E, 0x00a68b78);
    F.sv(0x28, 'ebx'); F.sv(0x2c, 'ebp'); F.sv(0x30, 'esi'); F.sv(0x34, 'edi');
    const K = deep(F, 0x38, p), { f, pv } = K;
    g.ebx = t;
    m.w32(u32(E - 0x18), t);
    const news = K.reg(NEWS);
    m.w32(u32(E - 0x24), news);
    Object.assign(g, { edi: con, ebp: grp, esi: p });
    const S = u32(E + 0xc), W = u32(E + 4);         // two reused argument slots
    const end = () => { K.log(t, grp, 1, 0, 0); K.drop(0x3c, grp); return 0; };
    const run = () => {
      if (con === 0 || grp === 0 || p === 0) return 0;             // never
      m.w32(u32(E - 0x10), m.u32(u32(con + 0x2c)));
      if (m.u32(u32(con + 0x28)) & 1) {
        if ((ask & 0xff) !== 0) return 0;                          // untested
        if (K.no(t, con, grp, 0x048003bb, 1)) {
          h('a448');
          if (!K.no(t, con, grp, 0x39, 0)) { h('a45d'); K.says(news, grp, 0x28, 2); }
          K.clear(con, 1, 0);
          K.mood(con, 0x19);
          return end();
        }
        if (i16(pv(0x10)) >= 0x109a) { h('a4b9'); return 0; }
        if (f(0x28, 0) <= 0x16) { h('a4ca'); return 0; }           // untested
        if (m.i8(u32(con + 0x33)) <= 2) { h('a4d1'); return 0; }   // untested
        h('a4d3');                                                 // untested
        K.says(news, grp, 0x28, 2);
        K.clear(con, 1, 0);
        K.mood(con, 0xf);
        return end();
      }
      if (K.al(0x006398a0, t, p, con, grp) === 0) return 0;
      if ((ask & 0xff) === 0) {
        h('9b73');
        if (f(0x164) <= 0xf && f(0x174) >= 0xa && !K.felt(t, con)) {
          h('9bbf');
          if (K.rnd(f(0x170) * 5) !== 0) return 0;
        }
        if (K.rnd(f(0x164)) === 0) { h('9c07'); return 0; }
        if (K.asked(1, 0, grp) !== 0) return 0;                    // untested
      }
      const rec = g.ebx = K.c(0x007cb1f0, p);
      if (rec === 0) { h('9c3d'); return 0; }
      m.w16(W, m.u16(u32(grp + 0x48)));
      const lg = m.u32(u32(grp + 0x88));
      if (lg !== 0) { h('9c5a'); m.w32(W, m.u32(W) + m.i16(u32(lg + 0x60)) * 0x32); }
      const boss = () => K.c(0x0074f5b0, grp, 1);
      if (boss() !== 0) {
        h('9c70');
        const a = i16(K.ov(boss(), 0xc));
        const rep = m.i16(u32(grp + 0x48));
        g.edi = lo16(g.edi, rep);
        let x = i32((m.i16(W) - a) / 5);
        const min = i32(-rep / 10);
        if (i16(x) < min) { h('9cbf'); x = min; }
        m.w32(S, i16(x));
        const n = ftol(i16(x) * 0.2);
        g.edi = con;
        m.w32(W, m.u32(W) + n);
      }
      m.w32(S, pv(0x10));
      if (K.club(grp) !== 0 && m.i8(u32(K.club(grp) + 0x110)) < 0 && i8(pv(0x19c)) > 0x41 && f(0x16c) < 0xf) {
        h('9d44');
        const c = f(0x16c) < 0xa ? 1.25 : 1.1;
        const x = m.i16(S);
        m.w32(S, x);
        m.w32(S, ftol(x * c));
      }
      const d = K.c(0x004c4610, con, u32(E - 0x14));
      m.w32(u32(E - 4), 0);
      const since = i32(K.c(0x00975770, TODAY, d));
      m.w32(u32(E - 4), 0xffffffff);
      m.w32(u32(E - 0x14), DATE_VT);
      const add = x => m.w32(S, u32(m.u32(S) + x));
      if (since < 0x16d) { h('9dc7'); add(f(0x16c) * -0x19); }
      else if (since < 0x2da) { h('9df1'); add(f(0x16c) * -0xa); }
      else if (since > 0x3e8) { h('9e1f'); add((f(0x16c) - 0x15) * 10); }
      if (f(0x16c) < 0xa && i8(pv(0x19c)) > 0x4b) { h('9e6d'); add(f(0x164) * 0x19); }
      // his marks this season (figure 0x1d) and before (0x1f)
      if (K.c2f(0x00413f30, rec, 5) > 5) {
        h('9ead');
        const o = K.reg(0x00d0d30c);
        const q = o === 0 ? 0 : m.u32(u32(o + 8));
        const lgs = q === 0 ? 0 : K.c(0x007ce5f0, q);
        if (q !== 0) g.edi = lgs;
        if (lgs !== 0) {
          let x = K.c2f(0x00428020, rec, 5) + 0.5;
          w64(m, u32(E - 0x20), x);
          x -= K.c2f(0x007cb100, lgs, 1);
          x = -(-x);
          w64(m, u32(E - 0x20), x);
          if (x > 1) { h('9f11'); x *= x; w64(m, u32(E - 0x20), x); }
          let c = 250;
          if (!(x < 0) && f(0x16c) >= 6) c = f(0x16c) < 0xb ? 175 : 125;
          add(ftol(x * c));
        }
      }
      let e = f(0x16c);
      g.edi = lo16(g.edi, e);
      if (f(0x16c) === 0x14 && f(0x164) > 5) {                     // untested
        const l = f(0x164) - 5;
        m.w32(u32(E - 0x20), l);
        e -= 5 - ftol(l * -0.5);
      } else e -= f(0x164);
      e = i16(e * 2);
      g.edi = lo16(g.edi, e);
      let x = i32(m.u32(S) - 2 * (e > 0 ? e * e : -(e * e)));
      const put = v => { x = i32(v); g.ebx = u32(x); m.w32(S, x); };
      put(x);
      const rep = () => m.i16(u32(grp + 0x48));
      const times = c => { m.w32(S, i16(x)); put(ftol(i16(x) * c)); };
      if (f(0x20) > 0 && f(0x16c) < 6 && f(0x174) < 0xb) {
        h('a08c');
        if (f(0x164) > 0xf && rep() < 0x109a) times(1.5);
        else if (rep() < 0x1676) times(1.25);
        else times(1);
      }
      if (rep() < 0x1c52 && f(0x28, 0) < 0x1e && i8(pv(0x19c)) > 0x4b && f(0x16c) < 0xf && f(0x164) > 0xa
        && i32(K.v(0x1cc, 0)) > 0x2bc && i16(pv(0x10)) > 0xcb2) {
        h('a18f');
        const r = rep();
        g.edi = lo16(g.edi, r);
        if (i16(pv(0x10)) > r + 0x2ee) {
          h('a1af');
          times(f(0x164) > 0xf && f(0x28, 0) > 0x13 && f(0x28, 0) < 0x1a ? 1.5 : 1.25);
        }
      }
      let w = wanted(K, m, F, E, grp, 0x60, 0xbc, ['a273'], true);
      if (w !== null) {
        g.edi = u32(w);
        if (f(0x28, 0) < 0x18 && i16(w) < 0xfa) { h('a2cc'); w = 0xfa; g.edi = w; }
        if (f(0x28, 0) > 0x1d && i16(w) > 0xfa) { h('a2ef'); w = 0xfa; g.edi = w; }
        else if (i16(w) > 0x2ee) { h('a32b'); w = 0x2ee; g.edi = w; }
        put(x + w);
      }
      if (i16(x) <= 0xcb2) { h('a33b'); return 0; }
      const lim = m.i16(W);
      g.edi = m.u32(W);
      if (lim >= 0x1e46) { h('a34a'); return 0; }
      if (f(0x28, 0) >= 0x20) { h('a361'); return 0; }
      const y = 0x32 - f(0x170);
      g.ebx = u32(y);
      if (i8(pv(0x19c)) <= y) { h('a395'); return 0; }
      const mine = m.i16(S);
      m.w32(S, mine);
      m.w32(S, lim);
      if (!(lim * f32(m, u32(E + 0x10)) < mine)) { h('a3c1'); return 0; }
      if ((ask & 0xff) !== 0) return 1;                            // untested
      h('a3e6');
      K.set(m.u32(u32(E + 8)), 1, 0);
      K.says(news, grp, 0x27, 2);
      K.log(t, grp, 1, 0, 1);
      return 0;
    };
    const r = run();
    off();
    return r;
  });

  // 00413f30, 00428020 (thiscall on a season's record; which; ret 4):
  // figures 0x1d (the matches played) and 0x1f (their average mark)
  for (const [addr, kind] of [[0x00413f30, 0x1d], [0x00428020, 0x1f]]) {
    def(addr, 1, 'f64', (R, t, which) => figure(R, u32(R.sp - 0x14), u32(t), kind, i8(which), 0, 0x401a0000));
  }

  // 0063a550 (thiscall; a player, his contract, the group, a pointer not
  // read, a flag; ret 0x14; al): the bit 2 (he wants a better contract)
  def(0x0063a550, 5, 'u8', (R, t, p, con, grp, fl, ask) => {
    const F = frame(R), { m, E, g } = F;
    t = u32(t); p = u32(p); con = u32(con); grp = u32(grp);
    const off = seh(R, E, 0x00a68b78);
    F.sv(0x20, 'ebx'); F.sv(0x24, 'ebp'); F.sv(0x28, 'esi'); F.sv(0x2c, 'edi');
    const K = deep(F, 0x30, p), { f, pv } = K;
    g.ebp = t;
    m.w32(u32(E - 0x1c), t);
    const news = K.reg(NEWS);
    m.w32(u32(E - 0x18), news);
    Object.assign(g, { edi: con, ebx: grp, esi: p });
    const run = () => {
      if (con === 0 || grp === 0 || p === 0) return 0;             // never
      m.w32(u32(E - 0x10), m.u32(u32(con + 0x2c)));
      if (m.u32(u32(con + 0x28)) & 2) {
        if ((ask & 0xff) !== 0) return 0;                          // untested
        const over = () => {
          if (i16(K.c(0x0075fcc0, vb(m, p, 8), 0)) !== 0 || i16(pv(0xc)) >= 0x1676 || f(0x170) >= 6) return false;
          h('a945');
          const y = (f(0x170) + 6) * 10;
          g.ebp = u32(y);
          const d = i16(K.c(0x00762880, con, TODAY, 0));
          g.ebp = t;
          return d < y;
        };
        g.ebp = t;
        if (!over() && !K.no(t, con, grp, 0x040002bb, 0)) { h('a997'); return 0; }
        if (!K.no(t, con, grp, 0x39, 0)) { h('a9b0'); K.says(news, grp, 0x28, 1); }
        K.clear(con, 2, 0);
        K.mood(con, K.no(t, con, grp, 0x200, 0) ? 0x19 : 0xf);
        K.log(t, grp, 2, 0, 0);
        K.drop(0x3e, grp);
        K.drop(0x3d, grp);
        return 0;
      }
      if (f(0x28, 0) < 0x11) { h('a5c4'); return 0; }
      if ((ask & 0xff) === 0) {
        if (f(0x16c) > 5 && f(0x164) < 0xf && !K.felt(t, con)) { h('a623'); return 0; }
        if (K.rnd(f(0x16c) * 0xf) !== 0) { h('a64e'); return 0; }
        if (K.asked(2, 0, grp) !== 0) { h('a66c'); return 0; }
      }
      if (K.no(t, con, grp, 0x040832fb, 0x10)) { h('a688'); return 0; }
      const left = i16(K.c(0x00762880, con, TODAY, 0));
      g.ebp = u32(left);
      if (left > 0x16d) {
        h('a6a4');
        if (m.i8(u32(con + 0x30)) > 0x4b && i16(K.c(0x007628c0, con, TODAY)) < 0x16d) { h('a6ba'); return 0; }
        if (m.i8(u32(con + 0x24)) < 0) return 0;                   // untested
      }
      if (i8(pv(0x19c)) < 0x32 && left > 0xb4) { h('a6df'); return 0; }
      const o = K.reg(0x00d0d30f);
      m.w32(u32(E + 8), 0);
      if (o === 0) return 0;                                       // untested
      const k = i8(K.c(0x005dd5b0, o, p, u32(E + 8), 1));
      if (k === 2 && (ask & 0xff) !== 0) return 1;                 // untested
      if (k !== 1) { h('a71b'); return 0; }
      if ((ask & 0xff) !== 0) return 1;                            // untested
      h('a74c');
      const pay = m.i32(u32(con + 0x10));
      let x = pay > 0xc350 ? 0x78 : pay > 0x7530 ? 0x7d : pay > 0x4e20 ? 0x96 : pay > 0x2710 ? 0xaf
        : pay > 0x1388 ? 0xe6 : pay > 0x7d0 ? 0x104 : 0x12c;
      g.ebp = u32(x);
      const put = d => { x = i32(x + d); g.ebp = u32(x); };
      put(f(0x16c) > 0xa ? (f(0x16c) - 6) * 5 : f(0x16c) * 2);
      put(-2 * f(0x164));
      put(2 * f(0x174));
      if (i8(pv(0x19c)) < 0) { h('a830'); put(Math.abs(i8(pv(0x19c))) * 2); }
      m.w16(u32(E - 0x10), m.u16(0x00d54fa8)); m.w16(u32(E - 0xe), m.u16(0x00d54faa));
      m.w32(u32(E - 0x14), DATE_VT);
      m.w32(u32(E - 4), 0);
      const d = i32(K.c(0x00975770, TODAY, u32(E - 0x14)));
      m.w32(u32(E - 4), 0xffffffff);
      if (i16(d) < 0x96) { h('a8ae'); put((0x96 - d) * 2); }
      if (m.i16(u32(E + 8)) <= i16(x)) { h('a8be'); return 0; }
      h('a8c4');
      K.says(news, grp, 0x27, 1);
      K.set(con, 2, 0);
      K.log(t, grp, 2, 0, 1);
      return 0;
    };
    const r = run();
    off();
    return r;
  });

  // a share of the worth by the contract's status (vf 0x20: 1, 2, 3)
  const share = (K, con, a, b, c) => {
    const st = () => i8(K.ov(con, 0x20));
    return st() === 1 ? a : st() === 2 ? b : st() === 3 ? c : 0;
  };

  // 0063aa50 (thiscall; as 00639af0): the bit 4 (he wants to be bought by a
  // greater club)
  def(0x0063aa50, 5, 'u8', (R, t, p, con, grp, fl, ask) => {
    const F = frame(R), { m, E, g } = F;
    t = u32(t); p = u32(p); con = u32(con); grp = u32(grp);
    F.sv(0x14, 'ebx'); F.sv(0x18, 'ebp'); F.sv(0x1c, 'esi'); F.sv(0x20, 'edi');
    const K = deep(F, 0x24, p), { f, pv } = K;
    g.ebp = t;
    m.w32(u32(E - 4), t);
    const news = K.reg(NEWS);
    m.w32(u32(E - 8), news);
    Object.assign(g, { ebx: con, edi: grp, esi: p });
    if (con === 0 || grp === 0 || p === 0) return 0;               // never
    if (m.u32(u32(con + 0x28)) & 4) {
      if ((ask & 0xff) !== 0) return 0;                            // untested
      if (!K.no(t, con, grp, 0x1bb, 0x29)) { h('b1d9'); return 0; }
      if (!K.no(t, con, grp, 0x39, 0)) { h('b1ee'); K.says(news, grp, 0x28, 3); }
      K.clear(con, 4, 0);
      K.mood(con, f(0x16c) > 0xe ? 0xf : 0xa);
      K.log(t, grp, 4, 0, 0);
      K.drop(0x3f, grp);
      return 0;
    }
    if ((ask & 0xff) === 0) {
      if (f(0x164) < 0xa && !K.felt(t, con)) { h('aad4'); return 0; }
      if (K.rnd(f(0x174) + 1) !== 0) { h('aafb'); return 0; }
      if (K.asked(4, 0, grp) !== 0) { h('ab1a'); return 0; }
      if (f(0x174) === 0x14 && K.rnd(0xfa) !== 0) { h('ab4a'); return 0; }
      if (f(0x16c) > 0xf && i8(pv(0x19c)) > 0x19 && K.rnd(0xfa) !== 0) { h('ab87'); return 0; }
    }
    if (K.no(t, con, grp, 0x117b, 0xa5)) { h('aba7'); return 0; }
    if (i16(pv(0x10)) < 0xea6) { h('abb8'); return 0; }
    const loy5 = f(0x164) * 5;
    g.ebp = u32(loy5);
    if (i16(pv(0x10)) + loy5 * 2 > 0x1c52) {
      h('abea');
      const r = m.i16(u32(grp + 0x48));
      g.ebp = lo16(g.ebp, r);
      if (i16(pv(0x10)) + 0x2ee < r) { h('ac02'); return 0; }
    }
    if (f(0x28, 0) < 0x13 && i16(pv(4)) < 0x8c) { h('ac2a'); return 0; }
    if (K.al(0x007a7460, p) === 0) { h('ac39'); return 0; }
    if (pv(0x68) & 0xff) { h('ac48'); return 0; }                  // untested
    if (m.u8(u32(con + 0x33)) === 0) { h('ac53'); return 0; }
    if (m.i8(u32(con + 0x32)) > 0) { h('ac5e'); return 0; }
    if (pv(0x3c, TODAY) & 0xff) { h('ac72'); return 0; }           // untested
    const Q = u32(E - 0x10), A1 = u32(E + 4);
    let top;
    if (m.u32(u32(grp + 0x20)) !== 0) {
      const main = () => K.c(0x004027f0, K.club(grp));
      if (K.club(grp) !== 0 && main() !== 0) {
        h('acac');
        top = m.i16(u32(main() + 0x48));
        g.ebx = top & 0xffff;
        m.w32(Q, top & 0xffff);
        const w = i16(pv(0x10));
        m.w32(A1, w);
        m.w32(A1, top);
        if (top * 0.7 > w) { h('ace8'); return 0; }
      } else { h('acf4'); top = 0x4e20; g.ebx = top; m.w32(Q, top); }  // untested
    } else {
      top = m.i16(u32(grp + 0x48));
      g.ebx = top & 0xffff;
      m.w32(Q, top & 0xffff);
    }
    const boss = () => K.c(0x0074f5b0, grp, 1);
    if (boss() !== 0) {
      h('ad0a');
      const a = K.ov(boss(), 0xc);
      const full = m.u32(Q);
      let d = i32(full - a);
      const w = i16(top), dw = i16(d), lim = w * 0.1;
      m.w32(A1, dw);
      m.w32(A1, w);
      w64(m, Q, lim);
      if (dw < -lim) { h('ad4b'); m.w32(A1, -w); d = ftol(-w * 0.1); }
      else if (dw > lim) { h('ad6a'); d = ftol(lim); }
      top = i32(full + d);
      g.ebx = u32(top);
      m.w32(Q, top);
    }
    let x = i32(pv(0x10));
    const put = v => { x = i32(v); g.ebp = u32(x); };
    put(x);
    const age = f(0x28, 0);
    put(x + (f(0x170) - 0x15) * (age <= 0x22 && age >= 0x15 ? 10 : 0x32));
    g.ebx = vb(m, p);
    const l = f(0x164);
    g.edi = lo16(g.edi, l);
    const e = i32(l - i8(F.v(0x24, g.ebx, 0x16c)));
    g.edi = u32(e);
    put(x + e * e * 4);
    m.w32(A1, x);
    const gX = g.ebx;
    let w = wanted(K, m, F, E, grp, 0x60, 0xbc, ['ae74']);
    g.ebx = gX;
    if (w !== null) {
      g.edi = u32(w);
      if (f(0x28, 0) > 0x1d && i16(w) > 0xfa) { h('aed5'); w = 0xfa; }
      else if (i16(w) > 0x2ee) { h('af11'); w = 0x2ee; }
      put(x + w);
      m.w32(A1, x);
    }
    g.edi = con;
    const c = share(K, con, 0.15, 0.05, -0.05);
    if (c !== 0) { h('af78'); m.w32(A1, i16(x)); put(x + ftol(i16(x) * c)); m.w32(A1, x); }
    g.ebp = con;
    const st = () => i8(K.ov(con, 0x20));
    let n = 2;
    const say = v => { n = i8(v); g.ebx = lo(g.ebx, n); };
    say(2);
    if (st() !== 1) say(st() === 2 ? 3 : st() !== 3 ? 5 : 4);
    if (f(0x174) === 0x14) say(n + 2);
    else if (f(0x174) > 0xe) say(n + 1);
    else if (f(0x174) < 6) say(n - 1);
    if (f(0x164) === 0x14) say(n - 1);
    else if (f(0x164) < 6) say(n + 2);
    if (f(0x28, 0) < 0x15) say(n + 3);
    else if (f(0x28, 0) < 0x17) say(n + 1);
    else if (f(0x28, 0) > 0x1e) say(n + 2);
    if (i16(pv(0x10)) > 0x1c52) say(n - 1);
    if (n < 1) say(1);
    const seen = m.i8(u32(con + 0x33));
    if (seen <= n) { h('b0ab'); return 0; }
    const mine = m.i16(A1);
    if (mine <= 0x1676) { h('b0ba'); return 0; }
    m.w32(u32(E + 8), mine);
    if (mine <= (0x21 - seen) * 0xfa) {
      h('b0df');
      const q = m.i16(Q);
      m.w32(u32(E + 8), q);
      if (!(q * f32(m, u32(E + 0x10)) < mine)) { h('b0f7'); return 0; }
    }
    if ((ask & 0xff) !== 0) return 1;                              // untested
    h('b111');
    if (K.rnd(f(0x17c) + 5) === 0) {
      h('b13a');
      const who = F.c(0x28, 0x007ce5c0, vb(m, p));
      g.edi = grp;
      F.c(0x30, 0x00623330, news, grp, who, 0);
    }
    g.edi = grp;
    K.says(news, grp, 0x27, 3);
    K.set(con, 4, 0);
    if (m.u32(u32(con + 0x28)) & 0x10) { h('b196'); K.clear(con, 0x10, 0); }
    K.log(t, grp, 4, 0, 1);
    return 0;
  });

  // 0063b270 (thiscall; as 00639af0): the bit 0x10 (he wants to be lent out
  // or sold, not played enough)
  def(0x0063b270, 5, 'u8', (R, t, p, con, grp, fl, ask) => {
    const F = frame(R), { m, E, g } = F;
    t = u32(t); p = u32(p); con = u32(con); grp = u32(grp);
    F.sv(0x14, 'ebx'); F.sv(0x18, 'ebp'); F.sv(0x1c, 'esi'); F.sv(0x20, 'edi');
    const K = deep(F, 0x24, p), { f, pv } = K;
    g.edi = t;
    m.w32(u32(E - 4), t);
    const news = K.reg(NEWS);
    m.w32(u32(E - 0x10), news);
    Object.assign(g, { ebp: con, ebx: grp, esi: p });
    if (con === 0 || grp === 0 || p === 0) return 0;               // never
    m.w32(u32(E - 8), m.u32(u32(con + 0x2c)));
    const bits = m.u32(u32(con + 0x28));
    if (bits & 4) { h('b2b6'); return 0; }
    if (bits & 0x10) {
      if ((ask & 0xff) !== 0) return 0;                            // untested
      if (!K.no(t, con, grp, 0x20dbb, 0x20)) { h('b913'); return 0; }
      h('b915');
      K.no(t, con, grp, 0, 0x20);
      K.clear(con, 0x10, 0);
      K.mood(con, K.no(t, con, grp, 0, 0x20) ? 0xf : 0xa);
      K.log(t, grp, 0x10, 0, 0);
      K.drop(0x3f, grp);
      return 0;
    }
    if ((ask & 0xff) === 0) {
      if (!K.felt(t, con)) { h('b2ef'); return 0; }
      if (K.asked(0x10, 0, grp) !== 0) { h('b30b'); return 0; }
    }
    if (K.no(t, con, grp, 0x25d7b, 0)) { h('b328'); return 0; }
    if (i16(pv(0x10)) < 0xcb2) { h('b339'); return 0; }
    const rep = m.i16(u32(grp + 0x48));
    g.ebx = lo16(g.ebx, rep);
    if (i16(pv(0x10)) < rep - 0x2ee) { h('b355'); return 0; }
    if (pv(0x68) & 0xff) { h('b364'); return 0; }                  // untested
    if (K.al(0x007a7460, p) === 0) { h('b373'); return 0; }
    if (m.u8(u32(con + 0x33)) === 0) { h('b37e'); return 0; }
    if (pv(0x20) & 0xff) { h('b38d'); return 0; }                  // untested
    if (pv(0x3c, TODAY) & 0xff) { h('b3a1'); return 0; }           // untested
    let n = 3;
    const say = v => { n = i8(v); g.ebx = lo(g.ebx, n); };
    say(3);
    if (i16(pv(0x10)) < 0x1a5e && f(0x16c) === 0x14) say(5);
    else if (f(0x174) > 0xe) say(4);
    else if (i16(pv(0x10)) > 0x109a && f(0x174) === 1) say(1);
    else if (f(0x174) < 6) say(2);
    if (f(0x16c) === 0x14) say(n + 2);
    else if (f(0x16c) > 0xe) say(n + 1);
    else if (i16(pv(0x10)) > 0x109a && f(0x16c) === 1) say(n - 2);
    else if (f(0x16c) < 6) say(n - 1);
    if (i16(pv(0x10)) < 0x109a) say(n + 1);
    else if (i16(pv(0x10)) > 0x1c52) say(n - 1);
    if (f(0x28, 0) < 0x17 || f(0x28, 0) > 0x22) say(n + 1);
    if (n < 1) say(1);
    if (m.i8(u32(con + 0x33)) < n) { h('b507'); return 0; }
    if (m.i8(u32(con + 0x32)) > 0) { h('b512'); return 0; }
    const Q = u32(E - 0xc), A1 = u32(E + 4), A3 = u32(E + 0xc);
    m.w16(Q, m.u16(u32(grp + 0x48)));
    let x = i32(pv(0x10));
    const put = v => { x = i32(v); g.ebp = u32(x); };
    put(x);
    if (f(0x28, 0) < 0x14) { h('b544'); m.w32(A1, i16(x)); put(ftol(i16(x) * 0.9)); }
    const d = i32(K.v(0x1cc, 1));
    g.edi = u32(d);
    if (f(0x28, 0) > 0x17) {
      if (d > 0x2da) { h('b59c'); put(x + (0x15 - f(0x174)) * 0x19); }
      else if (d > 0x16d) { h('b5c7'); put(x + (0x15 - f(0x174)) * 10); }
      else if (d < 0x3c) { h('b5f4'); put(x - f(0x174) * 0xa); }
    } else if (f(0x28, 0) > 0x14) {
      if (d > 0x16d) { h('b630'); put(x + (0x15 - f(0x174)) * 10); }
      else if (d < 0x3c) { h('b64b'); put(x - f(0x174) * 0x19); }
    }
    g.ebx = vb(m, p);
    let e = f(0x164) * 2;
    g.edi = u32(e);
    e = i32(e - i8(F.v(0x24, g.ebx, 0x16c)));
    g.edi = u32(e);
    put(x + e * e * 2);
    let w = wanted(K, m, F, E, grp, 0x84, 0x48, ['b6f3']);
    if (w !== null) {
      g.edi = u32(w);
      if (f(0x28, 0) > 0x1d && i16(w) > 0xfa) { h('b757'); w = 0xfa; }
      else if (i16(w) > 0x6d6) { h('b793'); w = 0x6d6; }
      put(x + w);
    }
    g.ebx = grp;
    g.edi = con;
    const c = share(K, con, 0.15, 0.1, -0.05);
    if (c !== 0) { h('b7fc'); m.w32(A3, i16(x)); put(x + ftol(i16(x) * c)); }
    m.w32(A3, i16(x));
    const q = m.i16(Q);
    m.w32(A3, q);
    if (!(q * f32(m, u32(E + 0x10)) < i16(x))) { h('b829'); return 0; }
    if (K.rnd(f(0x16c)) !== 0) { h('b850'); return 0; }
    if ((ask & 0xff) !== 0) return 1;                              // untested
    h('b86a');
    if (K.rnd(f(0x17c) + 0x14) === 0) {
      h('b893');
      F.c(0x30, 0x00623330, news, grp, F.c(0x28, 0x007ce5c0, vb(m, p)), 0);
    }
    K.says(news, grp, 0x27, 4);
    K.set(con, 0x10, 0);
    K.log(t, grp, 0x10, 0, 1);
    return 0;
  });

  // 0063bd90, 0063c0b0 (thiscall; a player, his contract, the group, a
  // flag; ret 0x10; al): the high bit 0x100 and the bit 0x20: a foreigner
  // who does not settle, with a club whose assistant (00755a80, its +0x20)
  // has little of the byte +0x2c
  const helper = (K, m, grp) => {
    const q = K.club(grp);
    if (q === 0) return 0;
    const s = K.c(0x00755a80, K.club(grp));
    if (s === 0) return 0;
    return m.u32(u32(K.c(0x00755a80, K.club(grp)) + 0x20));
  };
  const skill = (K, m, grp) => m.i8(u32(m.u32(u32(K.c(0x00755a80, K.club(grp)) + 0x20)) + 0x2c));
  const alien = (K, m, p, grp) => {
    const d = K.days();
    if (d > 0xc8 || d < 0x3c) { h('alien:days'); return false; }
    if (K.nat(grp) === 0) return false;                            // untested
    if (K.al(0x00723610, vb(m, p), grp, 1, 1) === 0) { h('alien:home'); return false; }
    if (K.al(0x00760380, vb(m, p, 8), grp) !== 0) { h('alien:mate'); return false; }
    return true;
  };
  def(0x0063bd90, 4, 'u8', (R, t, p, con, grp, ask) => {
    const F = frame(R), { m, E, g } = F;
    t = u32(t); p = u32(p); con = u32(con); grp = u32(grp);
    F.sv(0xc, 'ebx'); F.sv(0x10, 'ebp'); F.sv(0x14, 'esi'); F.sv(0x18, 'edi');
    const K = deep(F, 0x1c, p), { f } = K;
    g.ebx = t;
    m.w32(u32(E - 4), t);
    const news = K.reg(NEWS);
    m.w32(u32(E - 8), news);
    Object.assign(g, { ebp: con, edi: grp, esi: p });
    if (con === 0 || grp === 0 || p === 0) return 0;               // never
    if (m.u32(u32(con + 0x2c)) & 0x100) {
      if ((ask & 0xff) !== 0) return 0;                            // untested
      if (K.days() <= 0x15e && m.i8(u32(con + 0x30)) <= 0x32 && !K.no(t, con, grp, 0x3b, 0)) { h('c040'); return 0; }
      if (!K.no(t, con, grp, 0x39, 0)) { h('c05b'); K.says(news, grp, 0x28, 0x42); }
      K.clear(con, 0, 0x100);
      K.mood(con, 0xa);
      K.log(t, grp, 0, 0x100, 0);
      return 0;
    }
    if (K.no(t, con, grp, 0x7f, 0)) { h('bddf'); return 0; }
    if (helper(K, m, grp) === 0) { h('be2b'); return 0; }
    if (f(0x174) > 0xa && f(0x16c) > 0xa && f(0x160) > 0xa) { h('be82'); return 0; }
    if (!alien(K, m, p, grp)) return 0;
    const r = K.rnd(0x4b);
    m.w32(u32(E + 0xc), r);
    const b = g.ebx = vb(m, p);
    const age = f(0x28, 0);
    m.w32(u32(E + 8), age);
    if (age + i8(F.v(0x1c, b, 0x174)) > r) { h('bf30'); return 0; }
    if ((ask & 0xff) !== 0) return m.i8(u32(con + 0x30)) < 0x19 && skill(K, m, grp) < 0xa ? 1 : 0;   // untested
    const md = m.i8(u32(con + 0x30));
    g.ebx = lo(g.ebx, md);
    if (md >= i8(0xa - f(0x16c))) { h('bf61'); return 0; }
    const s = skill(K, m, grp);
    g.ebx = lo(g.ebx, s);
    if (s >= K.rnd(0xf)) { h('bf90'); return 0; }                  // untested
    h('bf96');
    K.says(news, grp, 0x27, 0x42);
    K.set(con, 0, 0x100);
    K.log(t, grp, 0, 0x100, 1);
    return 0;
  });
  def(0x0063c0b0, 4, 'u8', (R, t, p, con, grp, ask) => {
    const F = frame(R), { m, E, g } = F;
    t = u32(t); p = u32(p); con = u32(con); grp = u32(grp);
    F.sv(0xc, 'ebx'); F.sv(0x10, 'ebp'); F.sv(0x14, 'esi'); F.sv(0x18, 'edi');
    const K = deep(F, 0x1c, p), { f } = K;
    g.ebx = t;
    m.w32(u32(E - 8), t);
    const news = K.reg(NEWS);
    m.w32(u32(E - 4), news);
    Object.assign(g, { ebp: con, edi: grp, esi: p });
    if (con === 0 || grp === 0 || p === 0) return 0;               // never
    if (m.u32(u32(con + 0x28)) & 0x20) {
      if ((ask & 0xff) !== 0) return 0;                            // untested
      const day = m.i16(DAY);
      g.ebx = m.u32(DAY);
      const x = i32(K.v(8) + day);
      m.w32(u32(E + 0x10), x);
      const k = f(0x17c) >> 2;
      g.ebx = u32(k);
      const every = K.no(t, con, grp, 0x400000, 0) && x % (k < 1 ? 1 : k) === 0;
      g.ebx = t;
      if (!every && !K.no(t, con, grp, 0x1003b, 0)) { h('c37a'); return 0; }
      if (!K.no(t, con, grp, 0x39, 0)) { h('c39b'); K.says(news, grp, 0x28, 0x33); }
      K.clear(con, 0x20, 0);
      K.mood(con, 0xa);
      K.log(t, grp, 0x20, 0, 0);
      return 0;
    }
    if (f(0x174) > 0xa) { h('c109'); return 0; }
    if (f(0x16c) > 0xf) { h('c123'); return 0; }
    if (f(0x160) > 0xa) { h('c13d'); return 0; }
    if ((ask & 0xff) === 0 && f(0x174) > 5 && !K.felt(t, con)) { h('c184'); return 0; }
    if (K.no(t, con, grp, 0x50003f, 0)) { h('c19e'); return 0; }
    if (helper(K, m, grp) === 0) { h('c1da'); return 0; }
    if (!alien(K, m, p, grp)) return 0;
    const md = m.i8(u32(con + 0x30));
    g.ebx = lo(g.ebx, md);
    if ((ask & 0xff) !== 0) return skill(K, m, grp) + md < 0x2d ? 1 : 0;     // untested
    const s = skill(K, m, grp);
    m.w8(u32(E + 0x10), s);
    if (s + md >= K.rnd(0x28) + 5) { h('c280'); return 0; }
    h('c286');
    K.says(news, grp, 0x27, 0x33);
    K.set(con, 0x20, 0);
    K.log(t, grp, 0x20, 0, 1);
    return 0;
  });

  // 0063ba90 (thiscall; as 00639af0): the bit 0x100 (a man of standing whose
  // club stands still)
  def(0x0063ba90, 5, 'u8', (R, t, p, con, grp, fl, ask) => {
    const F = frame(R), { m, E, g } = F;
    t = u32(t); p = u32(p); con = u32(con); grp = u32(grp);
    F.sv(0xc, 'ebx'); F.sv(0x10, 'ebp'); F.sv(0x14, 'esi'); F.sv(0x18, 'edi');
    const K = deep(F, 0x1c, p), { f, pv } = K;
    g.edi = t;
    m.w32(u32(E - 4), t);
    const news = K.reg(NEWS);
    m.w32(u32(E - 8), news);
    Object.assign(g, { ebx: con, ebp: grp, esi: p });
    if (con === 0 || grp === 0 || p === 0) return 0;               // never
    if (m.u32(u32(con + 0x28)) & 0x100) {
      if ((ask & 0xff) !== 0) return 0;                            // untested
      if (!K.no(t, con, grp, 0x8023bb, 1)) { h('bd0b'); return 0; }
      if (!K.no(t, con, grp, 0x39, 0)) { h('bd22'); K.says(news, grp, 0x28, 6); }
      K.clear(con, 0x100, 0);
      K.mood(con, 0xa);
      K.log(t, grp, 0x100, 0, 0);
      K.drop(0x3c, grp);
      return 0;
    }
    if (K.al(0x006398a0, t, p, con, grp) === 0) return 0;
    if ((ask & 0xff) === 0) {
      if (!K.felt(t, con)) { h('bb0c'); return 0; }
      if (K.asked(0x100, 0, grp) !== 0) return 0;                  // untested
    }
    h('bb32');
    const D = u32(E + 8);
    pv(0x10); pv(0xc);
    const days = K.days();
    m.w32(u32(E + 4), days);
    const b = vb(m, p);
    m.w32(D, b);
    let x = f(0x16c) * 2 + 0x32;
    g.edi = u32(x);
    const l = i8(F.v(0x1c, b, 0x164));
    const md = m.i8(u32(con + 0x30)) + 0x64;
    m.w32(D, md);
    x = Math.imul(x - l - ftol(md * -0.1), 0x1e);
    g.edi = u32(x);
    const lg = m.u32(u32(grp + 0x88));
    if (lg !== 0) {
      h('bbbc');
      const rep = m.i16(u32(grp + 0x48));
      m.w16(u32(E + 0xc), rep);
      const w = i16(pv(0x10));
      m.w32(D, w);
      m.w32(D, rep);
      const k = m.i16(u32(lg + 0x60));
      x += rep * 0.8 < w && rep > k * 0x15e ? k * 0x14 : (k * 0x32) & 0xffff;
      g.edi = u32(x);
    }
    if (i16(x) < 0x3e8) { h('bc2f'); x = 0x3e8; g.edi = x; }
    m.w32(D, i16(x));
    if (!(i16(x) * f32(m, u32(E + 0x10)) < days)) { h('bc50'); return 0; }
    if (f(0x28, 0) >= 0x22) { h('bc6a'); return 0; }               // untested
    if (f(0x28, 0) <= 0x17) { h('bc82'); return 0; }               // untested
    if ((ask & 0xff) !== 0) return 1;                              // untested
    h('bc9e');
    K.says(news, grp, 0x27, 6);
    K.set(con, 0x100, 0);
    K.log(t, grp, 0x100, 0, 1);
    return 0;
  });

  // 0063c3f0 (thiscall; as 0063bd90): the bit 0x20000 (a man of 32 or more
  // who has been long enough where he is)
  def(0x0063c3f0, 4, 'u8', (R, t, p, con, grp, ask) => {
    const F = frame(R), { m, E, g } = F;
    t = u32(t); p = u32(p); con = u32(con); grp = u32(grp);
    F.sv(0xc, 'ebx'); F.sv(0x10, 'ebp'); F.sv(0x14, 'esi'); F.sv(0x18, 'edi');
    const K = deep(F, 0x1c, p), { f } = K;
    g.ebx = t;
    m.w32(u32(E - 4), t);
    const news = K.reg(NEWS);
    m.w32(u32(E - 8), news);
    Object.assign(g, { ebp: con, edi: grp, esi: p });
    if (con === 0 || grp === 0 || p === 0) return 0;               // never
    const bits = m.u32(u32(con + 0x28));
    if (bits & 0x20000) {
      if ((ask & 0xff) !== 0) return 0;                            // untested
      if (!(bits === 0x20000 && m.u32(u32(con + 0x2c)) === 0 && m.i8(u32(con + 0x30)) > 0x4b)
        && !K.no(t, con, grp, 0x10023b, 0)) { h('c778'); return 0; }
      if (!K.no(t, con, grp, 0x39, 0)) { h('c793'); K.says(news, grp, 0x28, 0x34); }
      K.clear(con, 0x20000, 0);
      K.mood(con, 0xa);
      K.log(t, grp, 0x20000, 0, 0);
      return 0;
    }
    if (f(0x16c) > 0xf) { h('c44c'); return 0; }
    if (f(0x174) === 0x14) { h('c466'); return 0; }
    if (f(0x28, 0) < 0x20) { h('c47e'); return 0; }
    if (f(0x164) < 0xc) { h('c498'); return 0; }
    if ((ask & 0xff) === 0 && !K.felt(t, con)) { h('c4cb'); return 0; }
    if (f(0x174) > 0xa) { h('c4e6'); return 0; }
    if (K.no(t, con, grp, 0x10023f, 0)) { h('c500'); return 0; }
    const na = K.v(0x60);
    g.edi = na;
    const nb = K.v(0x60);
    if (na === 0 || nb === 0) return 0;                            // untested
    const rb = m.i16(u32(nb + 0xbc));
    m.w32(u32(E + 8), rb);
    if (m.i16(u32(na + 0xbc)) < i16(ftol(rb * 0.5))) return 0;     // untested
    let x = f(0x174) < 0xf ? f(0x174) * 2 + 0x19 : (f(0x174) - 4) * 5;
    g.edi = u32(x);
    x += f(0x16c) < 0xf ? f(0x16c) * 2 : (f(0x16c) - 9) * 5;
    g.edi = u32(x);
    x += f(0x160) < 0xf ? f(0x160) * 2 : (f(0x160) - 9) * 5;
    x *= 0x14;
    if ((ask & 0xff) !== 0) x -= x > 0x578 ? 0x12c : x > 0x3e8 ? 0xc8 : x > 0x258 ? 0x64 : 0;   // untested
    if (x < 0x28a) { h('c68c'); x = 0x28a; }                       // untested
    g.edi = u32(x);
    if (K.days() <= x) { h('c6a8'); return 0; }
    const md = m.i8(u32(con + 0x30));
    g.ebx = lo(g.ebx, md);
    const b = g.edi = vb(m, p);
    const y = f(0x174);
    m.w32(u32(E + 8), y);
    if (y + i8(F.v(0x1c, b, 0x16c)) + md >= 0x19) { h('c6ed'); return 0; }
    if ((ask & 0xff) !== 0) return 1;                              // untested
    h('c70b');                                                     // untested
    g.edi = grp;
    K.says(news, grp, 0x27, 0x34);
    K.set(con, 0x20000, 0);
    K.log(t, grp, 0x20000, 0, 1);
    return 0;
  });

  // 0063cee0 (thiscall; a player, his contract, the group; ret 0xc; eax
  // dropped by both callers, 00645abe and 00645cfb): the bit 8 (a quarrel
  // with the manager)
  def(0x0063cee0, 3, null, (R, t, p, con, grp) => {
    const F = frame(R), { m, E, g } = F;
    t = u32(t); p = u32(p); con = u32(con); grp = u32(grp);
    F.sv(8, 'ebx'); F.sv(0xc, 'ebp');
    g.ebp = t;
    const news = F.c(0x14, REG, null, m.u8(NEWS));
    m.w32(u32(E - 4), news);
    g.ebx = con;
    if (con === 0) return 0;                                       // never
    F.sv(0x10, 'edi'); g.edi = grp;
    if (grp === 0) return 0;                                       // never
    F.sv(0x14, 'esi'); g.esi = p;
    if (p === 0) return 0;                                         // never
    const K = deep(F, 0x18, p), { f } = K;
    if (m.u32(u32(con + 0x28)) & 8) {
      if (m.i8(u32(con + 0x30)) <= 0x4b && !K.no(t, con, grp, 0x20, 0) && K.no(t, con, grp, 0x40000000, 0)) { h('d045'); return 0; }
      if (m.u32(u32(grp + 0x20)) !== 0) { h('d050'); return 0; }
      const man = () => K.c(0x00753030, K.club(grp));
      if (K.club(grp) === 0) return 0;                             // untested
      if (man() === 0) return 0;                                   // untested
      if (K.c(0x007ce5c0, vb(m, man())) === 0) return 0;           // untested
      if (!K.no(t, con, grp, 0x20, 0)) { h('d0b5'); K.says(news, grp, 0x28, 0x29); }
      K.clear(con, 8, 0);
      K.mood(con, 0x14);
      const q = man();
      g.ebx = m.u32(vb(m, p));
      const who = K.c(0x007ce5c0, vb(m, q));
      K.v(0x1c4, who);
      K.log(t, grp, 8, 0, 0);
      return 0;
    }
    if (!K.felt(t, con)) { h('cf2a'); return 0; }
    if (K.no(t, con, grp, 0x3b, 0)) { h('cf40'); return 0; }
    if (m.i8(u32(con + 0x30)) > 0x19) { h('cf4a'); return 0; }
    if (!K.no(t, con, grp, 0x40000000, 0)) { h('cf65'); return 0; }
    if (m.u32(u32(grp + 0x20)) !== 0) { h('cf70'); return 0; }
    if (K.rnd(f(0x174)) !== 0) { h('cf97'); return 0; }
    const boss = () => K.c(0x0074f5b0, grp, 1);
    if (boss() === 0) return 0;                                    // untested
    if (K.c(0x007ce5c0, vb(m, boss())) === 0) return 0;            // untested
    h('cfd1');
    K.says(news, grp, 0x27, 0x29);
    K.set(con, 8, 0);
    K.mood(con, -0x28);
    K.log(t, grp, 8, 0, 1);
    return 0;
  });

  // 0063d140 (thiscall; as 0063cee0; eax dropped by 00645ae9 and
  // 00645ce5): the bit 0x40 (does not get on at the club)
  def(0x0063d140, 3, null, (R, t, p, con, grp) => {
    const F = frame(R), { m, E, g } = F;
    t = u32(t); p = u32(p); con = u32(con); grp = u32(grp);
    F.sv(0xc, 'ebx'); F.sv(0x10, 'edi');
    g.ebx = t;
    m.w32(u32(E - 8), t);
    const news = F.c(0x18, REG, null, m.u8(NEWS));
    m.w32(u32(E - 4), news);
    g.edi = con;
    if (con === 0) return 0;                                       // never
    F.sv(0x14, 'ebp'); g.ebp = grp;
    if (grp === 0) return 0;                                       // never
    F.sv(0x18, 'esi'); g.esi = p;
    if (p === 0) return 0;                                         // never
    const K = deep(F, 0x1c, p), { f } = K;
    if (m.u32(u32(con + 0x28)) & 0x40) {
      if (K.club(grp) !== 0) {
        g.ebx = m.u32(vb(m, p));
        if (K.v(0x1ac, K.club(grp)) & 0xff) { h('d3af'); return 0; }
        g.ebx = t;
      }
      const md = m.i8(u32(con + 0x30));
      m.w8(u32(E + 8), md);
      const over = () => {
        if (md > 0x4b) return true;
        const r = K.rnd(0x1388);
        m.w32(u32(E + 0xc), r);
        return f(0x170) + md > r + 0x19 || K.no(t, con, grp, 0x0800003a, 0);
      };
      if (!over() && K.rnd(0x64) !== 0) { h('d421'); return 0; }
      if (!K.no(t, con, grp, 0x3b, 0)) { h('d43c'); K.says(news, grp, 0x28, 5); }
      K.clear(con, 0x40, 0);
      K.mood(con, 0x19);
      K.log(t, grp, 0x40, 0, 0);
      return 0;
    }
    if (!K.felt(t, con)) { h('d18e'); return 0; }
    if (K.no(t, con, grp, 0x0800003b, 0)) { h('d1a7'); return 0; }
    for (const s of [0x174, 0x17c, 0x170]) if (f(s) > 5 && K.rnd(0x64) !== 0) { h('d1e5'); return 0; }
    const md = m.i8(u32(con + 0x30));
    g.ebx = lo(g.ebx, md);
    if (f(0x170) + md > -0x19) { h('d267'); return 0; }
    const square = n => {
      const b = vb(m, p);
      m.w32(u32(E + 8), b);
      let x = f(0x174);
      g.ebx = u32(x);
      x = x * i8(F.v(0x1c, b, 0x174)) + n;
      g.ebx = u32(x);
      return K.rnd(x) === 0;
    };
    if (!(K.rnd(0x12c) === 0 && square(0))) {
      if ((m.u32(u32(con + 0x28)) | m.u32(u32(con + 0x2c))) === 0) { h('d2fe'); return 0; }  // untested
      if (!square(0x64)) { h('d33a'); return 0; }
    }
    h('d2b6');                                                     // untested
    K.says(news, grp, 0x27, 5);
    K.set(con, 0x40, 0);
    K.log(t, grp, 0x40, 0, 1);
    return 0;
  });

  // 0063d840 (thiscall; a player, his contract, the group, another person,
  // a mode; ret 0x14; al): the high bit 0x20 (at odds with somebody). Mode
  // 0, the only one 00645b0f asks for, ends it; 1, 2 and -1 are not ported.
  def(0x0063d840, 5, 'u8', (R, t, p, con, grp, other, mode) => {
    const F = frame(R), { m, E, g } = F;
    t = u32(t); p = u32(p); con = u32(con); grp = u32(grp);
    F.sv(0x14, 'ebx'); F.sv(0x18, 'ebp'); F.sv(0x1c, 'esi'); F.sv(0x20, 'edi');
    const K = deep(F, 0x24, p), { f } = K;
    g.ebp = t;
    m.w32(u32(E - 8), t);
    const news = K.reg(NEWS);
    m.w32(u32(E - 0x10), news);
    Object.assign(g, { edi: con, ebx: grp, esi: p });
    if (con === 0 || grp === 0 || p === 0) return 0;               // never
    const flag = (m.u32(u32(con + 0x2c)) & 0x20) !== 0, M = u32(E - 0x10);
    // what he and the other one are to each other now, at a place of the frame
    const tie = at_ => {
      if (F.c(0x24, 0x007ce5c0, vb(m, other)) === 0) return;                // untested
      m.w8(u32(at_ + 3), 0); m.w32(u32(at_ + 4), 0);
      m.w8(u32(at_ + 1), 0); m.w8(at_, 0x56); m.w8(u32(at_ + 2), 0xa);
      m.w32(u32(at_ + 4), F.c(0x24, 0x007ce5c0, vb(m, other)));
      m.w8(u32(at_ + 1), 3); m.w8(u32(at_ + 3), 0x16);
      K.c(0x00761e90, vb(m, p, 8), at_);
    };
    other = u32(other); mode = i8(mode);
    if (mode === 1 || mode === 2) {
      // a new player of his place, or a friend's going: he may want to leave
      if (flag) return 0;
      const more = (slot, n) => { const x = K.rnd(4) + n; g.ebp = u32(x); return f(slot) > x; };
      if (mode === 1) {
        if (K.al(0x007630f0, con, 0, 0x20) === 0) return 0;
        if (f(0x28, 0) < 0x17 || K.no(t, con, grp, 0x0200023f, 0x110)) return 0;
        h('d8eb');                                                          // untested
        if (!more(0x168, 7) || !more(0x164, 7)) return 0;
      } else {
        if (K.no(t, con, grp, 0x0200023f, 0x10) || f(0x28, 0) < 0x17) return 0;
        h('da4e');                                                          // untested
        if (!more(0x170, 8)) return 0;
        const x = g.ebp = K.rnd(4);
        if (f(0x17c) >= 0xc - x) return 0;
        K.says(news, grp, 0x27, 0x56);
      }
      h('d949');                                                            // untested
      g.ebp = other;
      const o = F.c(0x24 + 8, 0x007ce5c0, vb(m, other)), w = F.c(0x24 + 0xc, 0x007ce5c0, vb(m, p));
      K.c(0x0061f5f0, news, w, o, 0x13, 0x64);
      K.set(con, 0, 0x20);
      tie(M);
      K.log(t, grp, 0, 0x20, 1);
      return 1;
    }
    if (!flag) return 0;
    if (mode === -1) {
      h('dd1d');                                                            // untested
      K.says(news, grp, 0x28, 0x56);
      K.clear(con, 0, 0x20);
      K.mood(con, 0xf);
      K.c(0x0062c8a0, t, p, 0x13);
      g.edi = other;
      if (other !== 0) tie(u32(E - 8));
      K.log(t, grp, 0, 0x20, 0);
      return 1;
    }
    if (mode !== 0) return 0;
    const ends = () => {
      if (K.no(t, con, grp, 0x0200023f, 0)) return true;
      if (K.rnd(5) !== 0) { h('dbbf'); return false; }
      if (K.club(grp) !== 0 && m.i8(u32(K.club(grp) + 0x110)) > 2) { h('dbe2'); return K.rnd(f(0x170) + 1) !== 0; }
      const low = K.club(grp) !== 0 && m.i8(u32(K.club(grp) + 0x110)) >= 0;
      const x = f(0x170) + 1;
      g.ebp = u32(x);
      const r = K.rnd(f(0x164) + (low ? 5 : 0xa));
      m.w32(u32(E + 0x14), r);
      if (K.rnd(x) <= r) { h('dcb8'); return false; }
      g.ebp = t;
      return true;
    };
    if (!ends()) return 0;
    h('dcc2');
    K.says(news, grp, 0x28, 0x56);
    K.clear(con, 0, 0x20);
    K.mood(con, 0xf);
    K.c(0x0062c8a0, t, p, 0x13);
    K.log(t, grp, 0, 0x20, 0);
    return 1;
  });
  // 0063d490 (thiscall on the players' part; a player, his contract, the club,
  // the other man, 1 / 0 / -1; ret 0x14): the same for a young one (0x40)
  def(0x0063d490, 5, 'u8', (R, t, p, con, grp, other, mode) => {
    const F = frame(R), { m, E, g } = F;
    t = u32(t); p = u32(p); con = u32(con); grp = u32(grp); other = u32(other); mode = i8(mode);
    F.sv(0x10, 'ebx'); F.sv(0x14, 'ebp'); F.sv(0x18, 'esi'); F.sv(0x1c, 'edi');
    const K = deep(F, 0x20, p), { f } = K, M = u32(E - 8);
    g.ebx = t;
    m.w32(u32(E - 0xc), t);
    const news = K.reg(NEWS);
    m.w32(M, news);
    Object.assign(g, { edi: con, esi: p, ebp: other });
    if (con === 0 || grp === 0 || p === 0 || other === 0) return 0;         // never
    const flag = (m.u32(u32(con + 0x2c)) & 0x40) !== 0;
    const over = () => {
      K.clear(con, 0, 0x40);
      K.mood(con, 5);
      K.c(0x0062c8a0, t, p, 0x14);
      K.log(t, grp, 0, 0x40, 0);
      return 1;
    };
    if (mode === 1) {
      if (flag || K.al(0x007630f0, con, 0, 0x40) === 0) return 0;
      if (f(0x28, 0) < 0x17 || K.no(t, con, grp, 0x0200023f, 0x10)) return 0;
      h('d548');                                                            // untested
      for (const slot of [0x168, 0x164]) {
        const x = K.rnd(4);
        m.w32(u32(E + 0x14), x);
        if (f(slot) <= x + 7) return 0;
      }
      h('d5b4');                                                            // untested
      const o = F.c(0x20 + 8, 0x007ce5c0, vb(m, other)), w = F.c(0x20 + 0xc, 0x007ce5c0, vb(m, p));
      K.c(0x0061f5f0, news, w, o, 0x14, 0x64);
      K.set(con, 0, 0x40);
      if (F.c(0x20, 0x007ce5c0, vb(m, other)) !== 0) {
        m.w8(u32(M + 3), 0); m.w32(u32(M + 4), 0);
        m.w8(u32(M + 1), 0); m.w8(M, 0x56); m.w8(u32(M + 2), 0xa);
        m.w32(u32(M + 4), F.c(0x20, 0x007ce5c0, vb(m, other)));
        m.w8(u32(M + 1), 3); m.w8(u32(M + 3), 0x17);
        K.c(0x00761e90, vb(m, p, 8), M);
      }
      K.log(t, grp, 0, 0x40, 1);
      return 1;
    }
    if ((mode !== 0 && mode !== -1) || !flag) return 0;
    h('d67f:' + mode);                                                      // untested
    if (mode === -1 || K.no(t, con, grp, 0x23f, 0)) return over();
    if (K.rnd(5) !== 0) return 0;
    g.ebp = grp;
    if (K.club(grp) !== 0 && m.i8(u32(K.club(grp) + 0x110)) > 2) return K.rnd(f(0x170) + 5) !== 0 ? over() : 0;
    const low = K.club(grp) !== 0 && m.i8(u32(K.club(grp) + 0x110)) >= 0;
    const x = f(0x170) + 5;
    g.ebp = u32(x);
    const y = g.ebx = K.rnd(f(0x164) + (low ? 5 : 0x19));
    if (K.rnd(x) <= y) return 0;
    g.ebx = t; g.ebp = grp;
    return over();
  });
  // 0062c8a0 (thiscall; a person, a kind; ret 8; eax dropped by 0063dd00,
  // 0063dd48): his entries of the kind removed
  def(0x0062c8a0, 2, null, (R, t, p, kind) => {
    const F = frame(R), { m, E, g } = F;
    p = u32(p);
    F.sv(4, 'esi');
    g.esi = p;
    if (p === 0 || (kind & 0xff) === 0) return 0;                  // never
    F.sv(8, 'ebx');
    m.w8(u32(E + 4), 0);
    let i = 0;
    g.ebx = lo(g.ebx, 0);
    if (i8(F.v(0xc, vb(m, p), 0xa8)) <= 0) return 0;               // untested
    F.sv(0xc, 'edi');
    do {
      const k = g.edi = m.u32(u32(E + 4));
      if (m.u8(F.v(0x14, vb(m, p), 0xa4, k)) === (kind & 0xff)) { h('c8f1'); F.c(0x14, 0x007616d0, vb(m, p, 8), k); }
      i = i8(i + 1);
      g.ebx = lo(g.ebx, i);
      m.w8(u32(E + 4), i);
    } while (i < i8(F.v(0x10, vb(m, p), 0xa8)));
    return 0;
  });

  // 0063e9c0, 0063e320, 0063dde0, 0063e140 (thiscall; a player, his
  // contract, the group, set or see to its end, and for the last three a
  // flag; al): the high bits 8, 0x80, 0x10, 2
  function small(addr, args, bit, regs, saves, base, body, news) {
    def(addr, args, 'u8', (R, t, p, con, grp, on, x) => {
      const F = frame(R), { m, E, g } = F;
      t = u32(t); p = u32(p); con = u32(con); grp = u32(grp);
      ['ebx', 'ebp', 'esi', 'edi'].forEach((r, i) => F.sv(saves + 4 * i, r));
      const K = deep(F, base, p);
      g[regs[0]] = t;
      if (news.t) m.w32(u32(E - news.t), t);
      const n = K.reg(NEWS);
      if (news.n) m.w32(u32(E - news.n), n);
      g[regs[1]] = con; g[regs[2]] = grp; g[regs[3]] = p;
      if (con === 0 || grp === 0 || p === 0) return 0;             // never
      return body({ F, K, m, E, g, t, p, con, grp, on: i8(on), x: i8(x), n,
        has: (m.u32(u32(con + 0x2c)) & bit) !== 0 });
    });
  }
  small(0x0063e9c0, 4, 8, ['ebp', 'esi', 'ebx', 'edi'], 8, 0x18, ({ K, t, con, grp, on, has, n }) => {
    if (on !== 0) stop(0x0063e9fd, 'the bit is asked for');
    if (!has) return 0;
    if (K.rnd(K.f(0x164) + 5) !== 0) { h('ea86'); return 0; }
    h('ea88');
    K.says(n, grp, 0x28, 0x2d);
    K.clear(con, 0, 8);
    K.mood(con, 0xa);
    K.log(t, grp, 0, 8, 0);
    return 0;
  }, { n: 4 });
  small(0x0063e320, 5, 0x80, ['ebp', 'edi', 'ebx', 'esi'], 0xc, 0x1c, ({ F, K, m, E, g, t, p, con, grp, on, has, n }) => {
    if (on !== 0) stop(0x0063e36a, 'the bit is asked for');
    if (!has) return 0;
    const r = K.rnd(0x96), D = u32(E + 0x10);
    m.w32(D, r);
    const b = g.ebp = vb(m, p);
    const x = i32(K.f(0x170) / 2) + r;
    m.w32(D, x);
    if (i8(F.v(0x1c, b, 0x170)) <= x) { h('e430'); return 0; }
    h('e432');
    K.says(n, grp, 0x28, 0x17);
    K.clear(con, 0, 0x80);
    K.mood(con, 0x14);
    K.log(t, grp, 0, 0x80, 0);
    return 0;
  }, { t: 4, n: 8 });
  small(0x0063dde0, 5, 0x10, ['ebx', 'edi', 'ebp', 'esi'], 8, 0x18, ({ K, t, con, grp, on, x, has }) => {
    if (on !== 0) stop(0x0063de20, 'the bit is asked for');
    if (!has) return 0;
    if (x !== 0 && K.rnd(K.f(0x170) * 10) !== 0) { h('df38'); return 0; }
    h('df3a');
    K.clear(con, 0, 0x10);
    K.mood(con, 5);
    K.log(t, grp, 0, 0x10, 0);
    return 1;
  }, { t: 4 });
  small(0x0063e140, 5, 2, ['ebp', 'esi', 'ebx', 'edi'], 8, 0x18, ({ K, t, con, grp, x, has, n }) => {
    if (x === 1) {
      // asked for: unless he has it, or something stands against it
      if (has || K.al(0x007630f0, con, 0, 2) === 0 || K.no(t, con, grp, 0x2000003f, 0x10)) { h('e2a4'); return 0; }
      h('e1c3');
      K.set(con, 0, 2);
      K.log(t, grp, 0, 2, 1);
      return 1;
    }
    if (x === 0) {
      if (!has) { h('e1eb'); return 0; }
      h('e1fb');
      K.clear(con, 0, 2);
      K.mood(con, 0x14);
      K.log(t, grp, 0, 2, 0);
      return 1;
    }
    if (x !== -1) return 0;                                        // untested
    if (i8(K.pv(0x19c)) <= 0x3c) { h('e23a'); return 0; }
    if (K.rnd(0x3e8) !== 0) { h('e250'); return 0; }
    if (!has) { h('e257'); return 0; }                             // untested
    h('e259');                                                     // untested
    K.says(n, grp, 0x28, 0x14);
    K.clear(con, 0, 2);
    K.mood(con, 0x14);
    K.log(t, grp, 0, 2, 0);
    return 1;
  }, { n: 4 });

  // 0063fe30 (thiscall; a player, his contract, the group, another group,
  // the flag; ret 0x14; eax dropped): the bit 0x80, unsettled by a bigger
  // club. Without the flag, as 00645b2a calls it, it ends by chance; with it
  // it may begin.
  def(0x0063fe30, 5, null, (R, t, p, con, grp, other, on) => {
    const F = frame(R), { m, E, g } = F;
    t = u32(t); p = u32(p); con = u32(con); grp = u32(grp);
    const off = seh(R, E, 0x00a68b98);
    F.sv(0x30, 'edi');
    m.w32(u32(E - 0x2c), t);
    m.w32(u32(E - 0x24), F.c(0x38, REG, null, m.u8(NEWS)));
    m.w32(u32(E - 0x28), F.c(0x3c, REG, null, m.u8(0x00d0d320)));
    g.edi = con;
    F.sv(0x34, 'ebx'); g.ebx = grp;
    F.sv(0x38, 'esi'); g.esi = p;
    F.sv(0x3c, 'ebp');
    const K = deep(F, 0x40, p);
    if ((on & 0xff) !== 0) {
      other = u32(other);
      const L = u32(E - 0x18), news = m.u32(u32(E - 0x24)), end = l => { h('fe30:' + l); off(); return 0; };
      m.w32(u32(E - 0x1c), m.u32(u32(con + 0x2c)));
      if ((m.u32(u32(con + 0x28)) & 0x80) !== 0) return end('has');
      if (K.al(0x007630f0, con, 0x80, 0) === 0) return end('no');
      if (other === 0) return end('none');                               // untested
      const d = i16(m.u16(u32(grp + 0x48)) - m.i16(u32(other + 0x48)));
      let x = i32(d / 500) + (d > 0 ? 1 : 0);
      g.ebp = u32(x);
      if (x > 0 && (m.u32(u32(con + 0x28)) | m.u32(u32(con + 0x2c))) === 0) return end('ff20');
      m.w32(u32(E - 0x20), m.u32(u32(con + 0x28)));
      m.w32(u32(E - 0x1c), m.u32(u32(con + 0x2c)));
      if ((m.u32(u32(con + 0x28)) | m.u32(u32(con + 0x2c))) !== 0 && K.f(0x16c) < 0xa) { h('ff50'); g.ebp = u32(--x); }
      if (K.f(0x164) < 5) return end('ff67');
      const y = 5 - i16(x);
      g.ebx = u32(y);
      if (K.f(0x16c) < y && K.f(0x174) < y) return end('ffa9');
      if (K.no(t, con, grp, 0x1000003b, 0)) return end('ffc9');
      g.ebx = 0;
      m.w32(L, 0x00aca3cc); m.w32(u32(L + 4), 0); m.w8(u32(L + 8), 0);
      m.w32(u32(E - 4), 0);
      K.c(0x00760950, vb(m, p, 8), L, 0);
      const free = l => { K.c(0x00419050, L); return end(l); };
      if (m.i8(u32(L + 8)) > 0) return free('fffe');                     // untested
      let n = 3 * K.f(0x16c);
      n += 2 * K.f(0x174);
      n += 2 * K.f(0x17c);
      n += 2 * (5 * x + 0x14 - K.f(0x164));
      if (((m.u8(u32(con + 0x26)) >> 3) & 1) === 0) { h('0081'); n += 0x19; }
      n = i16(n);
      if (n < 1) { h('008a'); n = 1; }                                   // untested
      const N = u32(E + 0x14);
      g.ebx = u32(n); g.ebp = u32(n);
      m.w32(N, n);
      if (n >= K.rnd(0x78)) return free('00a4');
      h('00aa');
      K.says(news, other, 0x27, 0x38);                                  // the bigger club (006400ad: the fourth argument)
      K.set(con, 0x80, 0);
      g.ebp = grp;
      K.log(t, grp, 0x80, 0, 1);
      if (K.no(t, con, grp, 0x90000804, 0)) return free('0109');
      if (n >= 0x46 || K.rnd(m.i32(N)) !== 0) return free('0113');
      if ((K.v(0xf8) & 0xff) !== 0) return free('0146');
      const b = vb(m, p), eight = () => ((m.u8(u32(b + 0x10)) >> 3) & 1) !== 0;
      if (eight() && K.f(0x174) < 0xf && K.no(t, con, grp, 0x1000, 0)) stop(0x0064018b, 'he asks to go');
      if (eight() && K.f(0x174) < 0xf) {
        const md = m.i8(u32(con + 0x30));
        g.ebx = lo(g.ebx, md);
        if (md < -K.rnd(0x1e)) stop(0x00640208, 'he asks to go');
      }
      if (K.c(0x0074f5b0, grp, 1) !== 0 && m.i32(N) < K.rnd(0x46)) {
        h('0268');
        const z = K.c(0x0074f5b0, grp, 1);
        g.edi = m.u32(b);
        K.v(0x1c0, F.c(0x48, 0x007ce5c0, vb(m, z)), 0x32, 0);
      }
      return free('029f');
    }
    if (m.u32(u32(con + 0x28)) & 0x80) {
      const b = g.ebx = vb(m, p);
      let x = 0x69 - K.f(0x16c);
      g.ebp = u32(x);
      x -= i8(F.v(0x40, b, 0x174));
      g.ebp = u32(x);
      if (K.rnd(x) === 0) {
        h('6402fb');
        K.clear(con, 0x80, 0);
        K.mood(con, 5);
        K.log(t, grp, 0x80, 0, 0);
      }
    }
    off();
    return 0;
  });

  // 0063e4b0 (thiscall; a player, his contract, the group, the flag; ret
  // 0x10; eax dropped by 00645b8b): the high bit 0x80000, its end by chance
  def(0x0063e4b0, 4, null, (R, t, p, con, grp, on) => {
    const F = frame(R), { m, E, g } = F;
    t = u32(t); p = u32(p); con = u32(con); grp = u32(grp);
    F.sv(0xc, 'ebp'); F.sv(0x10, 'edi');
    g.ebp = t;
    m.w32(u32(E - 8), t);
    m.w32(u32(E - 4), F.c(0x18, REG, null, m.u8(NEWS)));
    g.edi = con;
    F.sv(0x14, 'ebx'); g.ebx = grp;
    F.sv(0x18, 'esi'); g.esi = p;
    if ((on & 0xff) !== 0) stop(0x0063e4fe, 'the bit is asked for');
    if ((m.u32(u32(con + 0x2c)) & 0x80000) === 0) return 0;
    const K = deep(F, 0x1c, p);
    const r = K.rnd(0x1e);
    g.ebp = u32(r);
    if (K.f(0x170) <= r) { h('e6da'); return 0; }
    h('e6dc');
    K.clear(con, 0, 0x80000);
    K.mood(con, 0x14);
    K.log(t, grp, 0, 0x80000, 0);
    return 0;
  });

  // 007636e0, 00763820, 00763960, 00763aa0, 00763be0, 00763d20 (thiscall on
  // a contract; a player, where to put the index; ret 8): among the people
  // he knows (vf 0xa8, 0xa4: 8 bytes each, a feeling, a kind, the person)
  // the first of his club whose job passes the test, with the feeling asked
  for (const [addr, feel, job] of [[0x007636e0, 2, 0x00722520], [0x00763820, 0x10, 0x00722520],
    [0x00763960, 2, 0x00722600], [0x00763aa0, 0x11, 0x00722600],
    [0x00763be0, 2, 0x007225c0], [0x00763d20, 0x12, 0x007225c0]]) {
    def(addr, 2, 'u32', (R, t, p, out) => {
      const F = frame(R), { m, E, g } = F;
      p = u32(p); out = u32(out);
      m.w32(u32(E - 4), u32(t));                                   // push ecx
      F.sv(8, 'esi');
      g.esi = p;
      if (p === 0) return 0;                                       // never
      if (F.v(0xc, vb(m, p), 0x90) === 0) return 0;                // untested
      F.sv(0xc, 'ebx'); F.sv(0x10, 'ebp');
      g.ebx = lo(g.ebx, 0);
      F.sv(0x14, 'edi');
      m.w8(u32(E + 4), 0);
      if (i8(F.v(0x18, vb(m, p), 0xa8)) <= 0) return 0;            // untested
      const fits = e => {
        if (e === 0 || m.u8(e) !== feel || m.u8(u32(e + 1)) !== 3) return false;
        const q = g.edi = m.u32(u32(e + 4));
        if (q === 0) return false;                                 // untested
        if ((F.c(0x1c, job, null, F.v(0x18, q, 0x9c)) & 0xff) === 0) return false;
        h(hx(addr).slice(-4) + ':job');
        if (F.v(0x18, q, 0x90) === 0) return false;
        if (F.c(0x18, 0x0074d2e0, F.v(0x18, q, 0x90)) === 0) return false;   // untested
        const b = g.ebp = vb(m, p);
        const c = F.c(0x18, 0x0074d2e0, F.v(0x18, q, 0x90));
        m.w32(u32(E - 4), c);
        return F.c(0x18, 0x0074d2e0, F.v(0x18, b, 0x90)) === c;
      };
      let i = 0;
      do {
        if (fits(F.v(0x1c, vb(m, p), 0xa4, m.u32(u32(E + 4))))) {
          h(hx(addr).slice(-4) + ':found');
          m.w8(out, i);
          return g.edi;
        }
        i = i8(i + 1);
        g.ebx = lo(g.ebx, i);
        m.w8(u32(E + 4), i);
      } while (i < i8(F.v(0x18, vb(m, p), 0xa8)));
      return 0;
    });
  }

  // 0063eae0, 0063f190, 0063f7e0 (thiscall; a player, his contract, the
  // group; ret 0xc; eax dropped by 00645b32, 00645b3c, 00645b46): the bits
  // 0x800, 0x1000, 0x2000: falls out with a team mate, a coach, the manager
  // he has a dislike for (feeling 2 becomes 0x10, 0x11, 0x12; back when it
  // ends)
  for (const [addr, bit, find, found, feel, what] of [
    [0x0063eae0, 0x800, 0x007636e0, 0x00763820, 0x10, 0x52],
    [0x0063f190, 0x1000, 0x00763960, 0x00763aa0, 0x11, 0x47],
    [0x0063f7e0, 0x2000, 0x00763be0, 0x00763d20, 0x12, 0x2a]]) {
    const mate = bit === 0x800, A = mate ? 0 : 1, L = hx(addr).slice(-4);
    const T = mate ? 'ebp' : 'ebx', G = mate ? 'ebx' : 'ebp';
    def(addr, 3, null, (R, t, p, con, grp) => {
      const F = frame(R), { m, E, g } = F;
      t = u32(t); p = u32(p); con = u32(con); grp = u32(grp);
      F.sv(0x1c, T); F.sv(0x20, 'edi');
      g[T] = t;
      m.w32(u32(E - 0x10), t);
      const news = F.c(0x28, REG, null, m.u8(NEWS));
      m.w32(u32(E - 0x14), news);
      g.edi = con;
      const I = u32(E - 0x18);
      m.w8(I, 0xff);
      if (con === 0) return 0;                                     // never
      F.sv(0x24, G); g[G] = grp;
      if (grp === 0) return 0;                                     // never
      F.sv(0x28, 'esi'); g.esi = p;
      if (p === 0) return 0;                                       // never
      const K = deep(F, 0x2c, p), { f } = K;
      const slot = () => {                 // the entry the finder pointed at
        const i = m.i8(I);
        return i < 0 || i > 0x100 ? 0 : K.v(0xa4, m.u32(I));
      };
      if (m.u32(u32(con + 0x28)) & bit) {
        const md = m.i8(u32(con + 0x30));
        g.ebx = lo(g.ebx, md);
        let q;
        if (md > 0x50 - f(0x174)) {
          h(L + ':glad');
          q = K.c(found, con, p, I);
          g.ebx = q;
        } else {
          if (!mate) g[G] = grp;
          else g.ebx = grp;
          if (K.club(grp) === 0) return 0;                         // untested
          const c = m.i8(u32(K.club(grp) + 0x110));
          g.ebx = lo(g.ebx, c);
          if (c <= K.rnd(6) + 2) { h(L + ':low'); return 0; }
          h(L + ':up');
          q = K.c(found, con, p, I);
          if (mate) { g.ebp = q; m.w32(u32(E + 4), q); } else m.w32(u32(E + 0xc), q);
          const calm = x => {              // x: his own virtual base
            const D = u32(E + 8), b = vb(m, x), y = 0x50 - i8(F.v(0x2c, b, 0x17c));
            m.w32(D, y);
            const z = y - i8(F.v(0x2c, b, 0x174));
            m.w32(D, z);
            return i8(F.v(0x2c, x, 0x19c)) >= z;
          };
          g.ebx = vb(m, p);
          if (!calm(p)) { h(L + ':sore'); return 0; }
          if (mate && K.c(0x00722050, q) !== 0) {
            const x = K.c(0x00722050, q);
            g.ebx = x;
            g.ebp = vb(m, p);
            // (his own two bytes again, against the other's mood)
            const D = u32(E + 8), y = 0x50 - f(0x17c);
            m.w32(D, y);
            const z = y - i8(F.v(0x2c, g.ebp, 0x174));
            m.w32(D, z);
            if (i8(F.v(0x2c, x, 0x19c)) < z) { h(L + ':sore2'); return 0; }
            g.ebp = q;
          }
        }
        const e = slot();
        if (e === 0) { h(L + ':none'); return 0; }
        m.w8(e, 2);
        if (q !== 0) {
          h(L + ':end');
          if (mate) F.c(0x3c, 0x0061f5f0, news, F.c(0x38, 0x007ce5c0, vb(m, p)), q, 0x28, what);
          else K.says(news, grp, 0x28, what);
        }
        K.clear(con, bit, 0);
        K.log(t, grp, bit, 0, 0);
        return 0;
      }
      if (K.al(0x007630f0, con, bit, 0) === 0) return 0;
      if (!K.felt(t, con)) { h(L + ':cold'); return 0; }
      if (mate && (K.pv(0x68) & 0xff)) return 0;                   // untested
      if (K.no(t, con, grp, 0x3b, 0)) { h(L + ':no'); return 0; }
      if (K.rnd(f(0x174) + 5) !== 0 && K.rnd(f(0x17c) + 5) !== 0 && K.rnd(f(0x170) + 5) !== 0) { h(L + ':dice'); return 0; }
      const q = K.c(find, con, p, I);
      g.ebp = q;
      m.w32(u32(mate ? E - 8 : E + 4), q);
      if (q === 0) { h(L + ':nobody'); return 0; }
      if (mate && K.c(0x00722050, q) !== 0 && (K.ov(K.c(0x00722050, q), 0x68) & 0xff)) return 0;   // untested
      h(L + ':one');
      const pair = (a, b) => {
        const v = g.ebx = vb(m, p);
        let x = f(a);
        g.edi = u32(x);
        x += i8(F.v(0x2c, v, b));
        g.edi = u32(x);
        const r = K.rnd(x);
        g.edi = u32(r);
        return r;
      };
      let r = mate ? pair(0x174, 0x17c) : pair(0x17c, 0x174);
      let d = K.days();
      g.edi = u32(r + 0x32);
      if (d < r + 0x32) { h(L + ':new'); return 0; }
      r = pair(0x174, 0x17c);
      d = i32(K.ov(q, 0x1cc, 1));
      g.edi = u32(r + 0x32);
      if (d < r + 0x32) { h(L + ':new2'); return 0; }
      if (m.i8(u32(con + 0x30)) < i8(0xe7)) { h(L + ':sad'); return 0; }
      const b = vb(m, p);
      g.ebx = g.ebp = b;
      m.w32(u32(E - 0xc), b); m.w32(u32(mate ? E + 4 : E - 8), b);
      let x = 0;
      const put = v => { x = i32(v); g.edi = u32(x); };
      put(f(0x28, 0));
      for (const s of [0x16c, 0x174, 0x170, 0x178]) put(x + i8(F.v(0x2c, b, s)));
      if (K.rnd(f(0x16c)) === 0) put(x - 3);
      if (K.rnd(f(0x170)) === 0) put(x - 5);
      g[A ? 'ebx' : 'ebp'] = con;
      if ((m.u32(u32(con + 0x28)) | m.u32(u32(con + 0x2c))) !== 0 || K.rnd(0x64) === 0) {
        h(L + ':more');
        if (K.rnd(f(0x174)) === 0) put(x - 0xf);
        if (K.rnd(f(0x17c)) === 0) put(x - 0xf);
      }
      if (!mate) g.ebp = b;
      if (i16(K.pv(0x10)) > 0x1194) {
        h(L + ':known');
        const rep = m.i16(u32(grp + 0x48));
        g[mate ? 'ebx' : 'ebp'] = lo16(b, rep);
        const w = i16(K.pv(0x10));
        if (!mate) g.ebp = q;
        // the two with a coach and the manager compare it with the low
        // word of the other man's address
        if (w > (mate ? rep : i16(q))) {
          put(x - 5);
          if (!mate && K.c(0x00722010, q) !== 0) {
            h(L + ':coach');
            const c1 = K.c(0x00722010, q);
            g.ebx = c1;
            const c2 = K.c(0x00722010, q);
            m.w32(u32(E + 4), c2);
            const c3 = K.c(0x00722010, q);
            m.w32(u32(E - 8), c3);
            let y = 0x3c - i8(K.ov(c1, bit === 0x1000 ? 0x54 : 0x64));
            g.ebx = lo(c1, y);
            y -= i8(K.ov(c2, 0x68));
            g.ebx = lo(c1, y);
            y = i8(y - i8(K.ov(c3, 0x70)));
            g.ebx = con;
            put(x - y);
          }
        }
      }
      if (!mate) g.ebp = q;
      const md = m.i8(u32(con + 0x30));
      if (md < i8(0xf1)) put(x - 5);
      else if (md < i8(0xdd)) put(x - 0xf);                        // never
      if (i16(x) < 0xf) put(0xf);
      if (K.rnd(i16(x)) !== 0) { h(L + ':calm'); return 0; }
      const e = slot();
      if (e === 0) return 0;                                       // untested
      h(L + ':begin');
      g.edi = mate ? q : grp;
      m.w8(e, feel);
      if (mate) F.c(0x3c, 0x0061f5f0, news, F.c(0x38, 0x007ce5c0, vb(m, p)), q, 0x27, what);
      else K.says(news, grp, 0x27, what);
      K.set(con, bit, 0);
      if (bit === 0x2000) K.clear(con, 8, 0);
      const N = u32(E - 8);
      m.w8(N, 0x56); m.w8(u32(N + 2), 0xa); m.w32(u32(N + 4), q); m.w8(u32(N + 1), 3);
      m.w8(u32(N + 3), mate ? 0x13 : bit === 0x1000 ? 0x14 : 0x15);
      K.c(0x00761e90, vb(m, p, 8), N);
      K.log(t, grp, bit, 0, 1);
      return 0;
    });
  }

  // 0061f5f0 (thiscall, this not used; a person, another, a kind, what; ret
  // 0x10; eax dropped by every caller here): the entry about the other in
  // the person's list, and for most beginnings a second one
  def(0x0061f5f0, 4, null, (R, t, p, q, kind, what) => {
    const F = frame(R), { m, E, g } = F;
    p = u32(p);
    F.sv(0x14, 'ebx');
    g.ebx = lo(g.ebx, what);
    F.sv(0x18, 'esi');
    g.esi = p;
    const put = (a, b0, b1, b2, b3, d) => { m.w8(a, b0); m.w8(u32(a + 1), b1); m.w8(u32(a + 2), b2); m.w8(u32(a + 3), b3); m.w32(u32(a + 4), d); };
    put(u32(E - 0x10), kind, 3, what, 0, q);
    F.c(0x1c, 0x00722030, p);
    F.c(0x20, 0x00761e90, F.c(0x20, 0x00722030, p), u32(E - 0x10));
    if ((kind & 0xff) !== 0x27 || [0x1a, 0x1b, 0x1d, 0x1f, 0x24].includes(what & 0xff)) return 0;
    h('f655');
    put(u32(E - 8), 0x55, 0, 0x1e, 0, 0);
    F.c(0x20, 0x00761e90, F.c(0x20, 0x00722030, p), u32(E - 8));
    return 0;
  });

  // 0062ce90, 0062cfe0, 0062d070 (thiscall; a player, his contract, the
  // group; ret 0xc; eax dropped by 00645b69, 00645b75, 00645b7f): the bits
  // 0x80000, 0x2000000, 0x400000 end by chance and his mood rises by 0x1e
  const lift = (F, con) => {
    const { m } = F, a = u32(con + 0x30), x = m.i8(a) + 0x1e;
    m.w8(a, x > 0x64 ? 0x64 : x);
  };
  def(0x0062ce90, 3, null, (R, t, p, con) => {
    const F = frame(R), { m, E, g } = F;
    p = u32(p); con = u32(con);
    F.sv(4, 'ebp'); g.ebp = con;
    if ((m.u32(u32(con + 0x28)) & 0x80000) === 0) return 0;
    F.sv(8, 'ebx'); F.sv(0xc, 'esi'); F.sv(0x10, 'edi');
    g.esi = p;
    const K = deep(F, 0x14, p), { f } = K;
    const x = 0x19 - f(0x17c), b = vb(m, p), D = u32(E + 8);
    g.edi = u32(x); g.ebx = b;
    const sum = () => { const y = f(0x16c); m.w32(D, y); return y + i8(F.v(0x14, b, 0x174)); };
    let n;
    if (sum() > 0x1e) n = 2 * x;
    else if (sum() > 0xe) n = 3 * x;
    else {
      g.esi = b;
      const y = f(0x174);
      g.ebx = u32(y);
      n = y + i8(F.v(0x14, b, 0x16c)) > 5 ? 5 * x : 10 * x;
    }
    if (K.rnd(i16(n)) !== 0) { h('cf8f'); return 0; }
    h('cf94');
    F.c(0x10 + 0xc, 0x007630c0, con, 0x80000, 0);
    lift(F, con);
    return 0;
  });
  for (const [addr, bit] of [[0x0062cfe0, 0x2000000], [0x0062d070, 0x400000]]) {
    def(addr, 3, null, (R, t, p, con) => {
      const F = frame(R), { m, g } = F;
      p = u32(p); con = u32(con);
      F.sv(4, 'esi'); g.esi = con;
      if ((m.u32(u32(con + 0x28)) & bit) === 0) return 0;
      const n = (0x1e - i8(F.v(8, vb(m, p), 0x17c))) * 5;
      if (F.rnd(0xc, i16(n)) !== 0) { h(hx(addr).slice(-4) + ':no'); return 0; }
      h(hx(addr).slice(-4) + ':end');
      F.c(0x10, 0x007630c0, con, bit, 0);
      lift(F, con);
      return 0;
    });
  }

  // 00631db0 (thiscall; a player, his contract, the group; ret 0xc; eax
  // dropped by 00645e7d): his mood drifts: down by the weight of the bits
  // set, up without any; by the club's nature, his status and the days he
  // has been there; a very unhappy man may be put on the bit 0x10000.
  // [bit, weight, only with a mood above]
  const LOW = [[1, 5], [2, 1, 0], [4, 1, 0], [8, 5], [0x10, 3, -0x19], [0x20, 3], [0x40, 1], [0x80, 5], [0x100, 1],
    [0x200, 3], [0x400, 1], [0x800, 5], [0x1000, 3, -0x19], [0x2000, 5], [0x4000, 1, 0], [0x8000, 1, 0], [0x20000, 5],
    [0x40000, 3], [0x80000, 5], [0x100000, 1, -0x32], [0x200000, 5], [0x400000, 1, -0x19], [0x800000, 3, -0x19],
    [0x1000000, 3, -0x4b], [0x2000000, 1], [0x4000000, 5], [0x8000000, 5], [0x10000000, 1], [0x20000000, 1, 0],
    [0x40000000, 1, 0x19], [0x80000000, 1]];
  const HIGH = [[1, 3], [2, 3], [4, 3], [8, 3], [0x10, 1], [0x20, 5], [0x40, 1], [0x80, 3], [0x80000, 3], [0x100, 3],
    [0x200, 5], [0x400, 5], [0x800, 0xa], [0x1000, 0xf], [0x2000, 5], [0x4000, 0xa], [0x8000, 3], [0x10000, 5]];
  def(0x00631db0, 3, null, (R, t, p, con, grp) => {
    const F = frame(R), { m, E, g } = F;
    p = u32(p); con = u32(con); grp = u32(grp);
    const off = seh(R, E, 0x00a68a33);
    F.c(0xec, REG, null, m.u8(NEWS));
    F.sv(0xe8, 'edi'); g.edi = grp;
    F.sv(0xec, 'esi'); g.esi = p;
    F.sv(0xf0, 'ebx'); F.sv(0xf4, 'ebp');
    const K = deep(F, 0xf8, p), { f, pv } = K;
    const club = K.club(grp);
    m.w32(u32(E - 0xe0), club);
    const low = g.ebp = m.u32(u32(con + 0x28)), high = m.u32(u32(con + 0x2c));
    const M = u32(E - 0xe4), D = u32(E - 0xd8);
    const mood = m.i8(u32(con + 0x30));
    m.w16(M, mood);
    m.w32(u32(E - 0xd0), high);
    const move = n => K.mood(con, n);
    const st = () => i8(K.ov(con, 0x20));
    const up = () => m.i8(u32(club + 0x110));
    const lateBit = () => {                // 006321d6: a club he does not like
      if ((K.v(0x1ac, club) & 0xff) === 0) return;
      h('2453');
      if (f(0x16c) > 0xe) { if (mood > 0x4b) move(-1); return; }
      if (f(0x16c) > 6) {
        if (mood > 0x4b) move(-3);
        else if (mood > -0x19) move(-1);
      } else move(mood <= 0x19 ? -3 : -5);
    };
    const run = () => {
      if ((low | high) !== 0) {
        let n = 0;
        for (const [b, w, min] of LOW) if ((low & b) !== 0 && (min === undefined || mood > min)) n += w;
        for (const [b, w] of HIGH) if (high & b) n += w;
        g.ebx = u32(n);
        if (n !== 0) {
          h('216b');
          const b = g.edi = vb(m, p);
          const a = f(0x174) >> 4;
          m.w32(D, a);
          const y = i16(i8(F.v(0xf8, b, 0x164)) - a + 0xa);
          if (n > 0x19 - y) { h('21ba'); n = y; }
          g.ebx = lo(n, -n);
          move(g.ebx);
        }
        g.ebx = m.u32(M);
        g.edi = con;
      } else {
        h('2224');
        g.ebx = 0;
        if ((pv(0x44) & 0xff) === 0 && f(0x174) > 0xe && m.u8(u32(grp + 0xa4)) === 0) { g.edi = con; move(5); }
        g.edi = con;
        g.ebx = club;
        if (club !== 0) {
          if (f(0x16c) > 0xe && up() > 2) { h('2297'); move(5); }
          const y = 0x32 - f(0x170);
          g.ebx = u32(y);
          if (i8(pv(0x19c)) > y && up() > 2) { h('22e0'); move(f(0x16c) > 0xe ? 5 : 3); }
        }
        if (i16(pv(0x10)) < 0x128e && f(0x174) > 5) {
          const b = g.edi = vb(m, p);
          const y = f(0x16c);
          g.ebx = u32(y);
          if (mood < y + i8(F.v(0xf8, b, 0x174)) - 0x19 && f(0x28, 0) < 0x17) {
            h('2380');
            move(f(0x16c) > 0xe || f(0x28, 0) < 0x15 ? 5 : 3);
          }
        }
        g.ebx = m.u32(M);
        const likes = mood < 0x32 && (K.v(0x1b0, club) & 0xff) !== 0;
        if (likes && f(0x16c) === 0x14) { h('240c'); g.edi = con; move(5); }
        else if (likes) { h('241a'); const y = f(0x16c); g.edi = con; move(y > 0xe ? 3 : 1); }
        g.edi = con;
      }
      lateBit();
      if (pv(0x20) & 0xff) {
        h('249f');
        const s = st();
        let x = 0x2710;
        const l = () => f(0x164);
        if (s === 1) { g.edi = 0x32; x = l() === 0x14 ? 0x3c : l() > 0xe ? 0x37 : l() < 6 ? 0x2d : 0x32; }
        else if (s === 2) { g.edi = 0x23; x = l() === 0x14 ? 0x32 : l() > 0xe ? 0x2d : l() < 6 ? 0x1e : 0x23; }
        else if (s === 3) { g.edi = 0xf; x = l() === 0x14 ? 0x19 : 0xf; }
        else if (s === 4) x = -0x23;
        else if (s === 5 || s === 6) x = -0x4b;
        const put = v => { x = v; g.edi = u32(x); };
        put(x);
        const age = f(0x28, 0);
        if (age < 0x12) put(x - 0x19);
        else if (age < 0x18 || age > 0x22) put(x - 0xa);
        if (f(0x170) === 1) put(x - 0x19);
        else if (f(0x170) < 6) put(x - 0xa);
        g.ebx = con;
        const had = m.i8(u32(con + 0x24));
        if (had < x) {
          h('2637');
          if (st() === 1 || st() === 2) move(-3);
          else if (st() === 5 || st() === 6) {
            const b = g.edi = vb(m, p);
            const y = f(0x16c) * 2;
            m.w32(D, y);
            if (mood > y + i8(F.v(0xf8, b, 0x174)) - 0x19) { h('26ae'); move(-1); }
          } else move(-1);
        } else if (had > x) {
          h('26bf');
          move(st() === 7 || st() === -1 || st() === 0 ? 1 : 3);
        }
      }
      if (club !== 0 && st() !== 7 && st() !== -1 && st() !== 0) {
        const lim = () => i8(K.c(0x00769960, p, club));
        if (lim() !== 5 && lim() !== 6) {
          const y = lim();
          g.edi = con;
          g.ebx = lo(g.ebx, y);
          if (st() < y) { h('276e'); move(f(0x17c) === 1 ? -5 : f(0x17c) < 0xa ? -3 : -1); }
        }
      }
      if ((low | high) === 0) {
        g.edi = con;
        const flags = m.u8(u32(con + 0x26));
        if ((flags & 8) === 0) return;
        h('2a6b');
        if (K.rnd(0x46) !== 0) return;
        if (K.al(0x0074ecf0, grp, 0) !== 0) stop(0x00632a90, 'the news of a content man at a club of a person');
        h('2af6');
        K.c(0x00763e70, con, flags & 0xf7);
        return;
      }
      const day = m.i16(DAY);
      g.edi = m.u32(DAY);
      if (i32(K.v(8) + day) % 0xe !== 0) { h('27e4'); return; }
      if (mood > -0x32) { h('27f0'); return; }
      const d = i32(K.v(0x1cc, 0));
      g.ebx = u32(d);
      const b = g.edi = vb(m, p);
      const y = (f(0x16c) + 0x12) * 5;
      m.w32(D, y);
      if (d < y + i8(F.v(0xf8, b, 0x170)) * 2) { h('2850'); return; }
      const pro = f(0x174);
      g.ebx = lo(g.ebx, pro);
      const amb = f(0x16c);
      m.w8(u32(E - 0xd9), amb);
      const r = i8(K.rnd(6) + 0xa);
      if (pro < r || amb < r) { h('28a0'); return; }
      g.edi = con;
      if (i16(K.c(0x00762880, con, TODAY, 0)) < 0xb4) { h('28c8'); return; }
      if (mood > -0x46) { h('28d4'); return; }
      g.ebp = low & 0x10000;
      if (low & 0x10000) { h('28e0'); return; }
      if (m.u8(u32(con + 0x26)) & 9) { h('28ea'); return; }
      if (K.v(0x154) & 0xff) { h('2903'); return; }
      if (K.al(0x0074ecf0, grp, 0) !== 0) stop(0x0063291f, 'the news of an unhappy man at a club of a person');
      h('29b3');
      if (!(st() === 1 || st() === 2 || (st() === 3 && m.i8(u32(con + 0x24)) > 0x19) || i16(pv(0xc)) > 0x1676)) {
        h('29e7');
        K.c(0x00763e70, con, 0xc);
        return;
      }
      const n = K.rnd(6);
      g.edi = u32(n);
      const am = f(0x16c);
      g.edi = u32(n + 0xa);
      if (am >= n + 0xa) {
        const b2 = g.esi = vb(m, p);
        if (i8(F.v(0xf8, b2, 0x164)) !== 0x14) { h('2a30'); return; }
      }
      h('2a36');
      g.esi = con;
      K.set(con, 0x10000, 0);
      m.w8(u32(con + 0x30), 0x9c);
    };
    run();
    off();
    return 0;
  });

  // 00645440 (thiscall on the morale manager): the people from its +8 up to
  // +0xc (then 006356d0 moves the slice on). A player without a club loses
  // form (his words +0xe, +0x10, +0x12) by the days he has been without; one
  // with a contract that counts has every mood seen to in turn, and once in
  // some days his mood drifts (00631db0). Its frame is aligned to 8.
  def(0x00645440, 0, 'u32', (R, t) => {
    const m = R.m;
    t = u32(t);
    if (R.regs && R.regs.ebp !== undefined && R.regs.ebp !== null) m.w32(u32(R.sp - 4), R.regs.ebp);
    const E = u32(((R.sp - 4) & ~7) + 4);
    const F = frame(R, E), { g } = F;
    g.ebp = u32(R.sp - 4);
    const off = seh(R, u32(E - 4), 0x00a68ca9);
    const L = o => u32(E - o);
    m.w32(L(0x44), 0);
    F.sv(0x50, 'ebx'); F.sv(0x54, 'ebp'); F.sv(0x58, 'esi');
    const all = m.u32(0x00d54efc);
    m.w32(L(0x34), all);
    g.ebx = t;
    F.sv(0x5c, 'edi');
    const count = m.u32(u32(m.u32(all) + 8));
    m.w32(L(0x3c), t);
    m.w32(L(0x20), count);
    const tm = F.c(0x64, REG, null, m.u8(0x00d0d310));
    m.w32(L(0x40), tm);
    let i = m.i32(u32(t + 8));
    m.w32(L(0x38), i);
    const B = L(0x48);

    // a man without a club
    const free = (p, K) => {
      const { pv, v } = K;
      let d = i32(v(0x1cc, 1));
      g.edi = u32(d);
      let k = 1;
      w64(m, L(0x2c), k);
      m.w32(B, d);
      if (d < 0x3c) { h('554c'); k = d * 0.01 + 0.4; w64(m, L(0x2c), k); }
      K.c(0x0076ae90, p, ftol(k * -10));
      d = i32(0x2710 - i32(Math.imul(d, d) / 10));
      g.edi = u32(d);
      const cap = d < 0x7d0 ? 0x7d0 : d;
      // one of his words within ten (or 25) times his vf 4 and the cap
      const hold = (get, put, n) => {
        g.ebp = cap;
        if (i16(pv(get)) > cap) { h('hold:cap'); pv(put, cap); }
        const low = i16(pv(4)) * n;
        g.ebp = u32(low);
        if (i16(pv(get)) < low) {
          h('hold:low');
          g.ebp = m.u32(p);
          pv(put, u32(Math.imul(pv(4), n)));
        }
      };
      hold(0xc, 0x188, 10);
      const n = ftol(k * -5);
      m.w16(L(0x30), n);
      K.c(0x0076ae50, p, n);
      hold(0x14, 0x18c, 0x19);
      K.c(0x0076adf0, p, m.u32(L(0x30)));
      g.ebp = cap;
      if (i16(pv(0x10)) > cap) { h('56a4'); g.edi = cap; pv(0x184, cap); }
      const low = i16(pv(4)) * 0x19;
      g.edi = u32(low);
      if (i16(pv(0x10)) < low) { h('56da'); g.edi = m.u32(p); pv(0x184, u32(Math.imul(pv(4), 0x19))); }
      const out = () => {
        if (v(0x84) !== 0) return false;
        if (i16(pv(0xc)) > 0x1388) return false;
        let r = K.rnd(0x64);
        g.edi = u32(r);
        const w = i16(pv(4));
        g.edi = u32(r + 0x4b);
        if (w > r + 0x4b) return false;
        r = K.rnd(0x64);
        g.edi = u32(r);
        if ((v(0x68) & 0xff) > r) return false;
        return K.rnd(0x64) !== 0;
      };
      if (out()) { h('5765'); return; }
      h('576b');
      if (tm === 0) return;                                        // untested
      if (m.u8(u32(vb(m, p) + 0x10)) & 1) { h('577f'); return; }
      if (K.rnd(i16(K.c(0x0075fcc0, vb(m, p, 8), 2)) + 3) !== 0) { h('57a7'); return; }
      const r = K.rnd(0x64);
      g.edi = u32(r);
      if (i32(v(0x1cc, 1)) <= r) { h('57d9'); return; }
      h('57df');
      K.c(0x00691f00, tm, p, 0, u32(-1), u32(-1), 0);
    };

    const player = (p, K) => {
      const { f, v, pv } = K;
      let grp = g.ebp = K.c(0x00723c90, vb(m, p));
      if (grp === 0) { h('57fb'); return; }                        // untested
      let con = g.edi = v(0xe4, grp);
      if (con === 0) return;                                       // untested
      if ((m.u32(u32(con + 0x28)) | m.u32(u32(con + 0x2c))) === 0) {
        const lg = m.u32(u32(grp + 0x30));
        if (lg === 0) { h('582a'); return; }
        if ((K.ov(lg, 0x1c, 1) & 0xff) === 0) { h('583b'); return; }
        if (K.nat(grp) !== 0 && m.u8(u32(K.nat(grp) + 0xbf)) === 0 && m.i16(u32(grp + 0x48)) < 0x1a5e) { h('5864'); return; }
      }
      if (i8(K.ov(con, 0x1c)) === 5) {
        grp = g.ebp = m.u32(u32(con + 0x38));
        h('5878');
        if (grp === 0) return;                                     // untested
      }
      m.w8(B, m.u8(u32(con + 0x33)));
      const idle = () => {                 // he has not been seen for long
        if (m.i8(B) <= K.rnd(4)) return;
        if (i16(pv(0x10)) <= 0xcb2) return;
        m.w16(B, m.u16(u32(grp + 0x48)));
        if (i16(pv(0x10)) + 0x4e2 <= m.i16(B) && i16(pv(0x10)) <= 0x2134) { h('58dd'); return; }
        const lg = m.u32(u32(grp + 0x30));
        if (lg === 0 || (K.ov(lg, 0x28) & 0xff) === 0) return;
        h('58fd');
        let n = i32(-1 - K.rnd(m.i16(u32(lg + 0x60))));
        m.w32(B, n);
        if (i8(K.ov(con, 0x20)) === 1) { n = i32(n + n); m.w32(B, n); }
        else if (i8(K.ov(con, 0x20)) === 2) { m.w32(B, i16(n)); n = ftol(i16(n) * 1.5); m.w32(B, n); }
        if (pv(0x20) & 0xff) { h('5960'); n = i32(i16(n) / 2); m.w32(B, n); }
        if (i16(n) === 0) { h('5974'); return; }
        K.c(0x0076adf0, p, n);
        const x = g.ebx = v(0x60);
        const same = K.nat(grp) === x;
        g.ebx = u32(n);
        K.c(0x0076ae50, p, same ? u32(n) : u32(i32(i16(n) / 2)));
        K.c(0x0076ae90, p, u32(i32(i16(n) / 4)));
        g.ebx = t;
      };
      idle();
      m.w32(L(0x2c), m.u32(u32(con + 0x28)));
      const hb = m.u32(u32(con + 0x2c));
      if (hb & 0x40008) {
        const x = i8(hb & 8 ? pv(0xbc) : v(0x174));
        if (K.rnd(x + 5) === 0 || m.i8(u32(con + 0x30)) > 0x41) { h('5a2f'); K.clear(con, 0, 8); }
      }
      const ONE = 0x3f800000, F12 = 0x3f99999a;
      const see = (addr, ...a) => K.c(addr, t, p, con, grp, ...a);
      see(0x00639af0, ONE, 0);
      see(0x0063a550, B, 0);
      see(0x0063aa50, ONE, 0);
      see(0x0063b270, F12, 0);
      see(0x0063bd90, 0);
      see(0x0063c0b0, 0);
      see(0x0063ba90, 0x3fc00000, 0);
      see(0x0063c3f0, 0);
      see(0x0063cee0);
      see(0x0063c7f0, 0, 0);
      if (K.club(grp) !== 0) K.c(0x0062ccd0, t, p, con, K.clubUnder(0, grp), 0);
      see(0x0063d140);
      K.reg(NEWS);
      see(0x0063d840, 0, 0);
      see(0x0063e9c0, 0);
      see(0x0063fe30, 0, 0);
      see(0x0063eae0);
      see(0x0063f190);
      see(0x0063f7e0);
      see(0x0063e320, 0, 0);
      see(0x0063e140, 0, u32(-1));
      see(0x0062ce90);
      see(0x0062cfe0);
      see(0x0062d070);
      see(0x0063e4b0, 0);
      see(0x0063dde0, 0, 1);
      const offered = () => {
        if (tm === 0) return false;                                // untested
        if (m.u8(u32(vb(m, p) + 0x10)) & 1) { h('5bb1'); return false; }
        if (i16(K.c(0x0075fcc0, vb(m, p, 8), 2)) !== 0) { h('5bc4'); return false; }
        if (K.al(0x0076a020, p) === 0) { h('5bcf'); return false; }
        const d = K.c(0x00547b90, con, L(0x1c));
        g.ebx = u32(m.u32(L(0x44)) | 1);
        m.w32(L(8), 0);
        m.w32(L(0x44), g.ebx);
        if (i32(K.c(0x00975770, d, TODAY)) > 0xb4) { h('5c01'); return false; }
        return K.rnd(0x1e) === 0;
      };
      const yes = offered();
      m.w32(L(8), 0xffffffff);
      if (m.u32(L(0x44)) & 1) { m.w32(L(0x44), m.u32(L(0x44)) & ~1); m.w32(L(0x1c), DATE_VT); }
      if (yes) { h('5c39'); K.c(0x00691f00, tm, p, 0, u32(-1), u32(-1), 0); }
      const b = g.ebx = vb(m, p);
      const own = K.c(0x00723c90, b);
      m.w32(B, own);
      if (F.v(0x60, b, 0x90) !== own) {
        h('5c7d');
        grp = g.ebp = v(0x90);
        if (grp === 0) return;                                     // untested
        con = g.edi = v(0xe4, grp);
        if (con === 0) return;                                     // untested
        g.ebx = t;
        see(0x0063aa50, ONE, 0);
        see(0x0063b270, F12, 0);
        see(0x0063d140);
        see(0x0063c3f0, 0);
        see(0x0063cee0);
      }
      g.ebx = t;
      m.w32(L(0x28), m.u32(u32(con + 0x2c)));
      m.w32(L(0x2c), m.u32(DAY));
      let k = 5;
      const put = x => { k = i8(x); m.w8(B, k); };
      put(5);
      const day = i32(v(8) + m.i16(L(0x2c)));
      m.w32(L(0x2c), day);
      if (f(0x174) === 1) put(0xa);
      else if (f(0x174) < 6) put(8);
      else if (f(0x174) === 0x14) put(2);
      else if (f(0x174) > 0xf) put(4);
      if (i16(pv(0xc)) > 0x1c52 && f(0x174) < 0xf) put(k + 2);
      else if (i16(pv(0x10)) > 0x1676) put(k + 1);
      if (K.al(0x00411e70, p) !== 0 && f(0x28, 0) > 0x17) { h('5e1d'); put(k + 1); }
      if (f(0x164) > 0xf) k = i8(k + 1);
      k = k < 2 ? 2 : k > 0xe ? 0xe : k;
      if ((m.u32(u32(con + 0x28)) & 0x400) && day % k === 0) { h('5e6b'); K.clear(con, 0x400, 0); }
      see(0x00631db0);
    };

    const end = () => m.i32(u32(t + 0xc));
    if (i < end()) {
      do {
        const lst = m.u32(all);
        let o = 0;
        if (i < m.i32(u32(lst + 8))) o = F.v(0x64, lst, 0x24, u32(i));
        else h('54c9');                                            // untested
        g.esi = o;
        if (F.c(0x60, 0x00722050, o) !== 0) {
          const p = g.esi = F.c(0x60, 0x00722050, o);
          const K = deep(F, 0x60, p);
          if (K.v(0x144) & 0xff) h('5501');
          else if (K.v(0x90) === 0) { h('552d'); free(p, K); }
          else player(p, K);
        }
        g.ebx = t;
        i++;
        m.w32(L(0x38), i);
      } while (i < end());
    } else h('54a3');                                              // untested
    const r = F.c(0x64, 0x006356d0, t, m.u32(L(0x20)));
    off();
    return r;
  });

  // 005dd5b0 (thiscall, this not used; a player, where to put a word, a
  // flag not read; ret 0xc; al): does he deserve a better contract: 3 when
  // it cannot be told, 1 yes, 0 no. The word is what a new contract
  // (0069a510 on a contract object of its own at E-0x74) would pay against
  // his pay now, in per cent.
  def(0x005dd5b0, 3, 'u8', (R, t, p, out, flag) => {
    const F = frame(R), { m, E, g } = F;
    p = u32(p); out = u32(out);
    const off = seh(R, E, 0x00a62348);
    const L = o => u32(E - o), OBJ = L(0x74);
    F.sv(0x90, 'ebp');
    F.c(0x94, 0x00764e20, OBJ);
    g.ebp = 0;
    m.w32(OBJ, 0x00afbcbc);
    m.w32(L(0x18), 0); m.w8(L(0x14), 0);
    m.w32(L(0x1c), 0x00afbc8c); m.w8(L(0x10), 0);
    m.w8(L(0x2f), 0); m.w8(L(0x44), 0); m.w8(L(0x38), 0);
    m.w16(out, 0);
    m.w32(L(4), 0);
    const done = (o, r) => { F.c(o, 0x00522dc0, OBJ); off(); return r; };
    if (F.c(0x98, REG, null, m.u8(0x00d0d309)) === 0) return done(0x94, 3);    // untested
    F.sv(0x94, 'esi'); g.esi = p;
    if (p === 0) return done(0x98, 3);                             // never
    const grp = o => F.v(o, vb(m, p), 0x90);
    if (grp(0x98) === 0) return done(0x98, 3);                     // untested
    if (m.u32(u32(grp(0x98) + 0x1c)) === 0) return done(0x98, 3);  // untested
    F.sv(0x98, 'ebx');
    const club = m.u32(u32(grp(0x9c) + 0x1c));
    m.w32(L(0x80), club);
    const per = g.ebx = F.c(0x9c, 0x00722030, vb(m, p));
    m.w32(L(0x7c), per);
    if (per === 0) return done(0x9c, 3);                           // untested
    F.sv(0x9c, 'edi');
    const K = deep(F, 0xa0, p), { f, pv } = K;
    const no = () => done(0xa0, 0);
    const con = g.edi = F.v(0xa0, vb(m, per), 0xdc);
    if (con === 0) return done(0xa0, 0);                           // untested
    const left = i16(K.c(0x00762880, con, TODAY, 0));
    m.w32(L(0x78), left);
    const since = i16(K.c(0x007628c0, con, TODAY));
    m.w32(L(0x88), since);
    const age = i8(F.v(0xa4, vb(m, per), 0x28, 0));
    const AGE = L(0x89);
    m.w8(AGE, age);
    K.ov(con, 0x20);
    let n = 0;
    const put = v => { n = i8(v); g.ebx = lo(g.ebx, n); };
    put(0);
    const a = f(0x16c) === 1 ? 0 : f(0x16c) === 0x14 ? 0x4e2 : f(0x16c) * 0x32;
    g.ebp = u32(a);
    if (i16(pv(0xc)) > a + 0x1676) put(5);
    else if (i16(pv(0xc)) > a + 0xcb2) put(2);
    else if (i16(pv(0x10)) - a < 0xcb2) put(-1);
    const had = m.i8(u32(con + 0x24));
    put(n + (had < -0x19 ? -5 : had < 0x19 ? -3 : had > 0x32 ? 3 : 1));
    if (f(0x170) === 1) put(n - 2);
    else if (f(0x170) < 6) put(n - 1);
    else if (f(0x170) === 0x14 && age > 0x15) put(n + (age > 0x17 ? 3 : 1));
    else if (f(0x170) > 0xf && age > 0x17) put(n + 1);
    const b = g.ebp = vb(m, p);
    const pro = f(0x174);
    m.w32(L(0x84), pro);
    const y = i8(F.v(0xa0, b, 0x16c)) + pro * 2;
    if (since < y + 0xf) put(n - 5);
    else if (since < y + 0x4b) put(n - 3);
    else if (since < y + 0xb4) put(n - 1);
    let k = 0x1c;
    if (n <= 6) { put(n + age); k = n; }
    m.w8(AGE, k);
    F.c(0xb4, 0x0069a510, OBJ, m.u32(L(0x7c)), m.u32(L(0x80)), 1, 0, 0);
    const want = m.i32(L(0x64)), pay = m.i32(u32(con + 0x10));
    g.ebp = u32(pay);
    m.w32(L(0x84), want);
    m.w32(L(0x7c), Math.imul(want, 0x64));
    m.w32(L(0x80), pay);
    m.w16(out, ftol(Math.imul(want, 0x64) / pay));
    const high = m.u32(u32(con + 0x2c));
    if ((high & 0x200) && f(0x174) > 6) { h('d978'); return done(0xa0, 1); }   // untested
    if (high & 0x400) { h('d98b'); return done(0xa0, 1); }                     // untested
    if (m.u32(u32(con + 0x28)) & 2) { h('d994'); return done(0xa0, 1); }       // untested
    const v = f(0x170);
    g.ebx = u32(left);
    if (left > 0x16d - v * 10) {
      h('d9c5');
      if (k < 0x15 || k > 0x22) return no();
    }
    if (want < pay) {
      h('d9e1');
      if (since <= 0x16d) return no();
      return left >= (0x19 - f(0x170)) * 5 ? no() : done(0xa0, 1);
    }
    if (left > 0x16d && since < (f(0x16c) + 3) * 10) { h('da4e'); return no(); }
    if (K.al(0x00763660, con) !== 0) { h('da5d'); return no(); }               // untested
    let lim;
    const over = (from, c, base) => {
      const x = pay - from;
      g.ebp = u32(x);
      m.w32(L(0x78), x);
      return base - ftol(x * c);
    };
    if (pay < 0xc80) lim = pay * 3;
    else if (pay < 0x30d4) lim = over(0xc80, -1.6, 0x2580);
    else if (pay < 0x9c40) lim = over(0x30d4, -1.4, 0x585c);
    else lim = over(0x9c40, -1.25, 0xeec0);
    if (want <= lim) { h('dae9'); return no(); }
    h('daef');
    return done(0xa0, 1);
  });

  // 00623330 (thiscall, this not used; the group, a person, a flag; ret
  // 0xc; al): the unhappy man's colleague tells of it: an entry of the kind
  // 0x26 in the person's list
  def(0x00623330, 3, 'u8', (R, t, grp, q, sure) => {
    const F = frame(R), { m, E, g } = F;
    grp = u32(grp); q = u32(q);
    F.sv(0xc, 'esi'); g.esi = q;
    F.sv(0x10, 'edi'); g.edi = grp;
    const con = F.v(0x18, q, 0xe4, grp);
    m.w32(u32(E + 4), con);
    if ((F.v(0x14, q, 0x9c) & 0xff) === 0) return 0;               // untested
    if (F.c(0x14, 0x0074d2e0, grp) === 0) return 0;                // untested
    if ((F.c(0x18, 0x00722520, null, F.v(0x14, q, 0x9c)) & 0xff) === 0) return 0;    // untested
    h('3386');
    F.sv(0x14, 'ebx'); F.sv(0x18, 'ebp');
    g.ebp = m.u32(q);
    let n = 0xc;
    const put = v => { n = i8(v); g.ebx = lo(g.ebx, n); };
    put(0xc);
    if (F.v(0x20, q, 0x1b0, F.c(0x1c, 0x0074d2e0, grp)) & 0xff) put(0xa);
    if (F.c(0x20, 0x00752d70, F.c(0x20, 0x0074d2e0, grp), q) & 0xff) put(n - 2);
    if (F.c(0x1c, 0x00722050, q) !== 0) {
      const p = F.c(0x1c, 0x00722050, q), rep = m.i16(u32(grp + 0x48));
      g.ebp = lo16(g.ebp, rep);
      const w = i16(F.v(0x1c, p, 0x10));
      m.w32(u32(E + 8), w);
      m.w32(u32(E + 8), rep);
      if (rep * 0.7 < w) { h('33fa'); put(n - 2); }
    }
    const tell = () => {
      const N = u32(E - 8);
      m.w8(N, 0x26); m.w8(u32(N + 2), 5); m.w32(u32(N + 4), grp); m.w8(u32(N + 1), 4); m.w8(u32(N + 3), 0);
      F.c(0x1c, 0x00722030, q);
      F.c(0x20, 0x00761e90, F.c(0x20, 0x00722030, q), N);
      return 1;
    };
    if ((sure & 0xff) !== 0) { h('3406'); return tell(); }         // untested
    if (n < 5) put(5);
    if (F.rnd(0x20, n) === 0) { h('3457'); return 0; }
    g.ebx = con;
    if (con === 0) return 0;                                       // untested
    const st = () => i8(F.v(0x1c, con, 0x20));
    if (st() !== 3 && st() !== 1 && st() !== 2) { h('3483'); return 0; }
    h('3485');
    return tell();
  });

  // ---- at midnight -------------------------------------------------------------

  // 0074ee70 (thiscall on a group; al dropped by 0063370f): how many of its
  // club's players of little loyalty (vf 0x174 below 15) with a manager's
  // record carry a mood: its byte +0xa4
  def(0x0074ee70, 0, 'u8', (R, t) => {
    const F = frame(R), { m, E, g } = F;
    t = u32(t);
    F.sv(0xd0, 'ebx'); F.sv(0xd4, 'ebp');
    g.ebp = t;
    g.ebx = lo(g.ebx, 0);
    let k = i16(F.c(0xe0, 0x00752bd0, m.u32(u32(t + 0x1c)), 0x32, u32(E - 0xc8)));
    let n = 0;
    if (k > 0) {
      F.sv(0xd8, 'esi'); F.sv(0xdc, 'edi');
      let a = u32(E - 0xc8);
      const C = u32(E - 0xcc);
      m.w32(C, k);
      do {
        g.edi = a;
        const x = m.u32(a);
        if (x !== 0) {
          const b = g.esi = vb(m, x);
          if (i8(F.v(0xe0, b, 0x174)) < 0xf && F.c(0xe0, 0x007220f0, b) !== 0) {
            const con = F.v(0xe4, b, 0xe4, t);
            if (con !== 0 && (m.u32(u32(con + 0x28)) | m.u32(u32(con + 0x2c))) !== 0) { h('eee4'); n = i8(n + 1); g.ebx = lo(g.ebx, n); }
          }
        }
        a = u32(a + 4);
        k--;
        m.w32(C, k);
      } while (k !== 0);
    }
    m.w8(u32(t + 0xa4), n);
    return n & 0xff;
  });

  // 006336b0 (no arguments; eax dropped by 0064898f): 0074ee70 for the
  // first group of every club with a league in play
  def(0x006336b0, 0, null, (R, t) => {
    const F = frame(R), { m, g } = F;
    F.sv(4, 'ebx');
    const all = g.ebx = m.u32(0x00d54edc);
    if (all === 0) return 0;                                       // never
    const cnt = () => m.i32(u32(m.u32(all) + 8));
    F.sv(8, 'edi');
    if (cnt() <= 0) return 0;                                      // never
    F.sv(0xc, 'esi');
    for (let i = 0; i < cnt(); i++) {
      g.edi = i;
      const club = g.esi = F.v(0x14, m.u32(all), 0x24, i);
      if (club === 0 || F.v(0x10, club, 0x34) === 0) continue;
      if ((F.v(0x14, F.v(0x10, club, 0x34), 0x1c, 1) & 0xff) === 0) continue;
      if (m.i8(u32(club + 0x60)) <= 0) continue;
      const grp = F.v(0x14, u32(club + 0x58), 0x24, 0);
      if (grp !== 0) F.c(0x10, 0x0074ee70, grp);
    }
    return 0;
  });

  // 0076d730 (vf 0x190 of a player; a value; ret 4): his byte +0x28, 0 .. 0x14
  def(0x0076d730, 1, 'u32', (R, t, v) => {
    const x = i8(v), y = x < 0 ? 0 : x > 0x14 ? 0x14 : x;
    R.m.w8(u32(u32(t) + 0x28), y);
    return y;
  });
  // 00798300 (vf 0xd8 of an official's class: 007266f0 on the whole object)
  def(0x00798300, 0, 'u32', (R, t) => at(R, R.sp, 0x007266f0, u32(t - R.m.i32(u32(t - 4)) - 0x18)));

  // ---- 00691f00: the clubs asked about a player -------------------------------

  // a list's functor search: is the dword `key` points at in the list (its
  // array at +4, the count's word at +8)? vt at E-8, the key's address at
  // E-4, the last element looked at at E-arg.
  function listed(F, list, vt, key, arg) {
    const { m, E } = F;
    m.w32(u32(E - 4), key);
    m.w32(u32(E - 8), vt);
    if (m.u32(u32(list + 4)) === 0) return false;
    const n = m.i16(u32(list + 8));
    for (let i = 0; i < n; i++) {
      const a = u32(m.u32(u32(list + 4)) + 4 * i);
      m.w32(u32(E - arg), a);
      if (m.u32(a) === m.u32(key)) return true;
    }
    return false;
  }

  // 00760ac0 (thiscall on a player's agent part; a club; ret 4; al): the club
  // added to the list +0x68 when it is not there
  def(0x00760ac0, 1, 'u8', (R, t, club) => {
    const F = frame(R), { g, E } = F;
    if (u32(club) === 0) { h('0acb'); return 0; }                  // untested
    F.sv(0xc, 'ebx'); F.sv(0x10, 'esi'); F.sv(0x14, 'edi');
    const list = g.edi = u32(t + 0x68);
    if (listed(F, list, 0x00afcc18, u32(E + 4), 0x18)) { h('0b4d'); return 0; }   // untested
    F.v(0x1c, list, 4, club);
    return 1;
  });

  // 00760be0 (the same object; a club; ret 4; al): is it in the list
  def(0x00760be0, 1, 'u8', (R, t) => {
    const F = frame(R), { E } = F;
    F.sv(0xc, 'ebx'); F.sv(0x10, 'esi'); F.sv(0x14, 'edi');
    return listed(F, u32(t + 0x68), 0x00afcc18, u32(E + 4), 0x18) ? 1 : 0;
  });

  // 0075a2a0 (thiscall on a club; a person's record; ret 4; al): their id
  // (+8) added to the club's list +0x100 when it is not there
  def(0x0075a2a0, 1, 'u8', (R, t, who) => {
    const F = frame(R), { m, E, g } = F;
    F.sv(0xc, 'ebp');
    who = g.ebp = u32(who);
    if (who === 0) { h('a2ac'); return 0; }                        // untested
    F.sv(0x10, 'ebx'); F.sv(0x14, 'esi');
    const list = g.esi = u32(t + 0x100);
    m.w32(u32(E + 4), m.u32(u32(who + 8)));
    F.sv(0x18, 'edi');
    if (listed(F, list, 0x00ae2b30, u32(E + 4), 0x1c)) { h('a33d'); return 0; }   // untested
    F.v(0x20, list, 4, m.u32(u32(who + 8)));
    return 1;
  });

  // 0067e230 (thiscall on the scouts; a person's record, a club; ret 8; al):
  // has the person's agent part the club in its list already (for one club
  // of the data the original also writes a line to a file)
  def(0x0067e230, 2, 'u8', (R, t, who, club) => {
    const F = frame(R), { m, E, g } = F;
    const off = seh(R, E, 0x00a6b24b);
    F.sv(0x41c, 'esi');
    who = g.esi = u32(who); club = u32(club);
    const a = F.c(0x420, 0x00722030, who);
    if (a === 0) { h('e25e'); off(); return 0; }                   // untested
    F.sv(0x420, 'edi');
    g.edi = club;
    let r = 0;
    if (F.c(0x428, 0x00760be0, a, club) & 0xff) {                  // untested
      if (F.v(0x424, club, 8) === 0x348) stop(0x0067e2a2, 'the scouts\' file');
      h('e3e4');
      r = 1;
    } else h('e3e8');
    void m;
    off();
    return r;
  });

  // 00685620 (thiscall on the scouts; a person's record, a club; ret 8; eax
  // dropped by 00691f00): the club shows its interest: the player hears of
  // it, both lists take it
  def(0x00685620, 2, null, (R, t, who, club) => {
    const F = frame(R), { m, E, g } = F;
    F.sv(0xc, 'ebx'); F.sv(0x10, 'ebp');
    who = g.ebp = u32(who);
    m.w32(u32(E - 8), t);
    const ag = g.ebx = F.c(0x14, 0x00722030, who);
    m.w32(u32(E + 4), ag);
    if (ag === 0) { h('582a'); return 0; }                         // untested
    F.sv(0x14, 'esi'); F.sv(0x18, 'edi');
    club = g.edi = u32(club);
    if (club !== 0 && m.i8(u32(club + 0x60)) > 0) {
      const ls = g.esi = u32(club + 0x58);
      if (F.v(0x20, ls, 0x24, 0) !== 0) {
        const grp = m.i8(u32(club + 0x60)) > 0 ? F.v(0x20, ls, 0x24, 0) : 0;
        if (F.c(0x20, 0x0074ecf0, grp, 1) & 0xff) { h('5828'); return 0; }   // untested
      }
    }
    if (F.c(0x24, 0x0067e230, m.u32(u32(E - 8)), who, club) & 0xff) { h('5828:b'); return 0; }
    const mor = F.c(0x20, REG, null, m.u8(0x00d0d319));
    m.w32(u32(E - 8), mor);
    if (mor !== 0 && i16(F.c(0x1c, 0x00754570, club)) > 0x109a) {
      const con = g.ebx = F.v(0x1c, who, 0xdc);
      const grp = F.v(0x1c, who, 0x90);
      g.edi = grp;
      const p = g.esi = F.c(0x1c, 0x00722050, who);
      if (con !== 0 && grp !== 0 && p !== 0) {
        m.w16(u32(E - 4), m.u16(u32(grp + 0x48)));
        if (m.i16(u32(E - 4)) + 0x2ee < i16(F.c(0x1c, 0x00754570, m.u32(u32(E + 8))))) {
          let k = 0;
          if (F.b(0x1c, p, 0x16c) < 6) { h('5741'); k = 0x3f99999a; }
          else if (F.b(0x1c, p, 0x16c) < 0xa) { h('5762'); k = 0x3f8ccccd; }
          else if (F.b(0x1c, p, 0x16c) < 0xf) { h('5783'); k = 0x3f866666; }
          if (k !== 0) F.c(0x30, 0x00639af0, m.u32(u32(E - 8)), p, con, grp, k, 0);
        }
      }
      g.ebx = ag; g.edi = club;
    }
    const at0 = () => F.v(0x1c, vb(m, ag), 0x90);
    if (at0() !== 0 && F.c(0x1c, 0x0074d2e0, at0()) !== 0 && F.c(0x1c, 0x0074d2e0, at0()) === club) { h('5828:c'); return 0; }
    F.c(0x20, 0x00760ac0, ag, club);
    F.c(0x20, 0x0075a2a0, club, who);
    const p = F.c(0x1c, 0x00722050, who);
    if (p !== 0) {
      h('580f');
      const a = u32(vb(m, p, 8) + 0x94);
      m.w8(a, m.u8(a) + 1);
    }
    return 0;
  });

  // 00678670, 006786b0 (two dwords; ret 8; this not used): of a club's
  // places (their count's byte +1, the 0x28-byte places at the dword +4)
  // the one that names the person (his id, +8) at +0x1c, or at +0x14
  for (const [addr, off] of [[0x00678670, 0x1c], [0x006786b0, 0x14]]) {
    def(addr, 2, 'u32', (R, _, rec, who) => {
      const F = frame(R), { m } = F;
      F.sv(4, 'esi'); F.sv(8, 'edi');
      const n = m.i8(u32(rec + 1));
      if (n <= 0) return 0;                                        // untested
      const a = m.u32(u32(rec + 4)), id = m.u32(u32(who + 8));
      for (let i = 0; i < n; i++) if (m.u32(u32(a + 0x28 * i + off)) === id) return u32(a + 0x28 * i);
      return 0;
    });
  }

  // 00754900 (thiscall on a club; a player; ret 4; al): could he be of use
  // there: his standing against the first (else the third) group's word
  // +0x48, weighed by the nations and the club, by his age
  def(0x00754900, 1, 'u8', (R, t, p) => {
    const F = frame(R), { m, E, g } = F;
    const arg = u32(E + 4);
    F.sv(0xc, 'ebp'); F.sv(0x10, 'esi');
    t = u32(t); p = g.esi = u32(p);
    F.sv(0x14, 'edi'); g.edi = t;
    const v = (slot, ...a) => F.v(0x18 + 4 * a.length, vb(m, p), slot, ...a);
    const pv = slot => i16(F.v(0x18, p, slot));
    const age = () => i8(v(0x28, 0));
    const f0 = x => { m.w32(arg, x); return i32(x); };
    // the word +0x48 of the group (kind 0, else 2)
    const first = () => {
      let q = F.c(0x1c, 0x00752b10, t, 0);
      if (q === 0) q = F.c(0x1c, 0x00752b10, t, 2);
      return q === 0 ? null : m.i16(u32(q + 0x48));
    };
    const nat = m.u32(u32(t + 0x9c));
    let w;
    if (nat !== 0 && v(0x60) !== 0) {
      g.ebp = nat;
      if ((F.c(0x1c, 0x0075bb10, nat, v(0x60)) & 0xff) === 0) {
        w = first();
        if (w === null || w < 0x5dc) { h('497f'); w = 0x5dc; }
        g.edi = u32(w);
        if (v(0x98) === 0) { h('499c'); w += 0xbb8; }
        else if (F.v(0x18, p, 0x44) & 0xff) { h('49af'); w += 0x5dc; }       // untested
        w = i16(w); g.edi = u32(w);
        let k = 0x00bfcdd0;
        if (age() <= 0x17) h('49cc');
        else if (age() > 0x17 && age() < 0x1e) { h('4a1c'); k = 0x00ab6d30; }
        const a = f0(pv(0x10));
        return f0(w) * f64(m, k) < a ? 0 : 1;
      }
    }
    if (nat !== 0 && v(0x60) !== 0) {
      const a = m.i8(u32(m.u32(u32(t + 0x9c)) + 0xa7));
      g.ebp = lo16(g.ebp, a);
      let q;
      if (v(0x90) !== 0 && F.c(0x18, 0x0074d2f0, v(0x90)) !== 0) { h('4afe'); q = F.c(0x18, 0x0074d2f0, v(0x90)); }
      else { h('4b1b'); q = v(0x60); }
      let b = m.i8(u32(q + 0xa7));
      if (b === 0) { h('4b39'); b = 0xa; }                         // untested
      let r = f0(a) / f0(b);
      w64(m, u32(E - 8), r);
      if (r < f64(m, 0x00ab6d28)) { h('4b67'); r = f64(m, 0x00ab6d28); w64(m, u32(E - 8), r); }
      else if (r > 1) { h('4b7e'); r = 1; w64(m, u32(E - 8), r); }
      const y = first();
      w = ftol(f0(y === null ? 0x5dc : y) * f64(m, u32(E - 8)));
    } else {
      h('4be2');
      const y = first();
      w = ftol(f0(y === null ? 0x5dc : y) * f64(m, 0x00afbe08));
    }
    if (m.u8(u32(t + 0xa3)) !== 1) { h('4c2e'); w = ftol(f0(i16(w)) * f64(m, 0x00adb628)); }
    if (m.u8(u32(m.u32(u32(t + 0x9c)) + 0xa4)) !== 1) { h('4c55'); w = ftol(f0(i16(w)) * f64(m, 0x00ab5ec8)); }
    g.ebp = u32(w);
    if (v(0x98) === 0) { h('4c85'); w += 0xbb8; }
    else if (F.v(0x18, p, 0x44) & 0xff) { h('4c98'); w += 0x5dc; }           // untested
    w = i16(w); g.ebp = lo16(g.ebp, w);
    if (w < 0xabe) { h('4a87'); return 0; }
    if (w > 0x1770) { h('4dac'); return 1; }
    const both = () => { const x = pv(0x10); g.edi = u32(x); return x + pv(0xc); };
    let k = 1;
    let sum;
    if (age() <= 0x17) { h('4ccb'); sum = both(); }
    else if (age() > 0x17 && age() < 0x1e) { h('4d29'); sum = both(); k = f64(m, 0x00adb5c8); }
    else if (age() >= 0x1e) { h('4d76'); sum = both(); k = f64(m, 0x00ac3710); }
    else return 1;                                                 // never
    f0(sum);
    return f0(w << 1) * k < sum ? 0 : 1;
  });

  // 00679bd0 (thiscall on the scouts, not used but for the text; a player,
  // a place's kind, its positions' word; ret 0xc): the least a player there
  // is asked for, by the place, his age, standing and club
  def(0x00679bd0, 3, 'u32', (R, t, p, kind, pos) => {
    const F = frame(R), { m, E, g } = F;
    const off = seh(R, E, 0x00a6b138);
    F.sv(0x1c, 'esi');
    p = g.esi = u32(p);
    if (p === 0) { h('9bf1'); off(); return 0x17d7840; }           // untested
    F.sv(0x20, 'ebx'); F.sv(0x24, 'ebp'); F.sv(0x28, 'edi');
    const arg = u32(E + 4), box = u32(E - 0x18);
    const age = i8(F.v(0x30, vb(m, p), 0x28, 0));
    g.ebx = lo(g.ebx, age);
    const club = g.ebp = F.v(0x2c, vb(m, p), 0x98);
    let x;
    const by = (old, low, prime, young, high) => (age > old ? low : age >= prime ? high : high + young);
    if (pos & 1) { h('9c3e'); x = by(0x22, 0x16e360, 0x19, -0x2dc6c0, 0x4c4b40); }
    else if (pos & 0x2006) { h('9d3c'); x = by(0x22, 0x16e360, 0x16, -0x7270e0, 0x989680); }
    else if (pos & 0x38) { h('9d17'); x = by(0x21, 0x1e8480, 0x15, -0x895440, 0xbebc20); }
    else if (pos & 0x1040) { h('9cf4'); x = by(0x20, 0x2625a0, 0x14, -0x989680, 0xe4e1c0); }
    else {                                                         // untested
      h('9c89');
      F.c(0x2c, 0x0097ac30, box);
      m.w32(box, 0x00ab53f8);
      m.w32(u32(E - 4), 0);
      F.c(0x30, 0x0097cef0, box, 0x00bfd960);
      const n = F.c(0x2c, 0x007ce5c0, vb(m, p));
      F.c(0x38, 0x00979650, box, 1, n === 0 ? 0 : u32(n + 0xc), u32(-1));
      x = 0xf4240;
      m.w32(arg, x);
      m.w32(u32(E - 4), 0xffffffff);
      F.c(0x2c, 0x00401290, box);
    }
    const put = v => { x = i32(v); g.edi = u32(x); m.w32(arg, x); };
    put(x);
    const pv = slot => i16(F.v(0x2c, p, slot));
    if (age < 0x18 && pv(8) > 0x78) { h('9d75'); put(ftol(x * f64(m, 0x00bee868))); }
    if (pv(0xc) > 0x1c52) { h('9d97'); put(ftol(x + x)); }
    else if (pv(0xc) > 0x1388) { h('9dac'); put(ftol(x * f64(m, 0x00ab6d30))); }
    else if (pv(0xc) > 0xea6) { h('9dc5'); put(ftol(x * f64(m, 0x00adb5c8))); }
    if (club !== 0 && age < 0x22) {
      if (i16(F.c(0x2c, 0x00754570, club)) > 0x1c52) { h('9df0'); x = ftol(x * f64(m, 0x00ab6d30)); }
      else if (i16(F.c(0x2c, 0x00754570, club)) > 0x128e) { h('9e09'); x = ftol(x * f64(m, 0x00adb5c8)); }
    }
    off();
    return u32(x);
  });

  // 00754740 (thiscall on a club; ax): its standing with its manager's and
  // its chairman's weights, from the first (else the third) group's word
  // +0x48 up to 0x2710
  def(0x00754740, 0, 'u16', (R, t) => {
    const F = frame(R), { m, E, g } = F;
    F.sv(0x10, 'ebx'); F.sv(0x14, 'ebp'); F.sv(0x18, 'esi'); F.sv(0x1c, 'edi');
    t = g.edi = u32(t);
    const tmp = u32(E - 0xc);
    const f0 = x => { m.w32(tmp, x); return i32(x); };
    const one = 1, K = f64(m, 0x00bfddc8);
    let x = ftol(m.i32(u32(t + 0xa8)) * f32(m, 0x00adc664) + f64(m, 0x00bfccf8));
    g.ebx = u32(x);
    let q = g.esi = F.c(0x20, 0x00753030, t);
    if (q !== 0 && (F.v(0x20, vb(m, q), 0x140) & 0xff) === 0) {
      h('4787');
      let a = i8(F.v(0x20, vb(m, q), 0x164));
      g.ebp = u32(a);
      a = f0(a - i8(F.v(0x20, q, 0x44)));
      const b = f0(i16(x));
      x = ftol((a * K + one) * b);
      g.ebx = u32(x);
    }
    q = g.esi = m.u32(u32(t + 0xb4));
    if (q !== 0) {
      h('47e0');
      const p = g.ebp = vb(m, q);
      const a = f0(i8(F.v(0x20, q, 0x44)));
      const b = f0(i8(F.v(0x20, p, 0x164)) - a);
      w64(m, u32(E - 8), b * K + one);
      const c = f0(i8(F.v(0x20, q, 0x4c)));
      const d = (c - f64(m, 0x00adb7d8)) * f64(m, 0x00b054f0) + one;
      const e = ftol(f0(i16(x)) * f64(m, u32(E - 8)));
      x = ftol(d * f0(i16(e)));
      g.ebx = u32(x);
    }
    const first = () => {
      let y = F.c(0x24, 0x00752b10, t, 0);
      if (y === 0) y = F.c(0x24, 0x00752b10, t, 2);
      return y === 0 ? 0x5dc : m.i16(u32(y + 0x48));
    };
    if (i16(x) < first()) { h('48a0'); return first() & 0xffff; }
    if (i16(x) > 0x2710) { h('48da'); return 0x2710; }             // untested
    return x & 0xffff;
  });

  // 00696970 (thiscall on a player's agent part; the player, a club, a
  // place; ret 0xc): what the club would pay him: 006861d0's mark of him for
  // the place, by the positions, the club's status, his age, standing and
  // ability; -0x186a0 without a club or place
  const PAY = [           // the positions' bit, the factor, the ages from which he fades, the five statuses' sums
    [0x40, 0x00ab62b8, 0x1a, [0x00bfe260, 0x00bfe268, 0x00bfe270, 0x00bfe278, 0x00bfe280]],
    [0x20, 0x00beda10, 0x1b, [0x00bfe240, 0x00bfe248, 0x00bfe268, 0x00bfe250, 0x00bfe258]],
    [8, 0x00adb628, 0x1b, [0x00bfdbd0, 0x00bfe240, 0x00bfe260, 0x00bfe230, 0x00bfe238]],
    [0x10, 0x00ab6d28, 0x1b, [0x00beda20, 0x00bfe210, 0x00bfe218, 0x00bfe220, 0x00bfe228]],
    [4, 0x00af0f60, 0x1c, [0x00bfe1e8, 0x00bfe1f0, 0x00bfe1f8, 0x00bfe200, 0x00bfe208]],
    [0, 0x00bfe1c0, 0x1f, [0x00bfe1c8, 0x00bfe1d0, 0x00beda20, 0x00bfe1d8, 0x00bfe1e0]],
  ];
  const ABOVE = [0x00bfe170, 0x00bfe178, 0x00bfe180, 0x00ab6eb0, 0x00bfdc18];
  // the least by the age 0x10 .. 0x28
  const LEAST = { 0x10: 0x00bfe150, 0x11: 0x00beda20, 0x12: 0x00bfe260, 0x13: 0x00bfdc28, 0x1c: 0x00bfe158, 0x1d: 0x00bfdc28,
    0x1e: 0x00bedac0, 0x1f: 0x00bfe260, 0x20: 0x00bfdbd0, 0x21: 0x00bfe160, 0x22: 0x00bfe168, 0x23: 0x00bfdbf8,
    0x24: 0x00bfdbc8, 0x25: 0x00bfdbc8, 0x26: 0x00bfdbc8, 0x27: 0x00bfdbc8, 0x28: 0x00bfdbc8 };
  def(0x00696970, 3, 'u32', (R, t, p, club, place) => {
    const m = R.m, E0 = R.sp;
    m.w32(u32(E0 - 4), R.regs && R.regs.ebp ? R.regs.ebp : 0);
    const S = u32(((E0 - 4) & ~7) - 0x58);
    const F = frame(R, S), { g } = F;
    g.ebp = u32(E0 - 4);
    const L = o => u32(S + o);
    const sv = (o, r) => { const v = g[r]; if (v !== undefined && v !== null) m.w32(L(o), v); };
    sv(8, 'ebx'); sv(4, 'esi'); sv(0, 'edi');
    w64(m, L(0x28), f64(m, 0x00bfe288));
    m.w32(L(0x1c), t); m.w8(L(0xf), 0);
    const NONE = 0xfffe7960;
    p = g.esi = u32(p); club = u32(club); place = u32(place);
    if (p === 0) return NONE;                                      // untested
    g.edi = club;
    if (club === 0 || m.u32(u32(club + 0xd0)) === 0 || place === 0) { h('79f6'); return NONE; }   // untested
    g.ebx = place;
    const c = (addr, ecx, ...a) => F.c(4 + 4 * a.length, addr, ecx, ...a);
    const v = (slot, ...a) => F.v(4 + 4 * a.length, vb(m, p), slot, ...a);
    const pv = slot => i16(F.v(4, p, slot));
    const cv = slot => F.v(4, club, slot);
    const rate = () => i16(c(0x00754570, club));
    const i4 = (o, x) => { m.w32(L(o), x); return i32(x); };
    const f8 = (o, x) => { w64(m, L(o), x); return x; };
    const q = o => f64(m, L(o));
    const k = a => f64(m, a);
    const status = i8(c(0x00754400, club));
    m.w8(L(0xd), status);
    const age = i8(v(0x28, 0));
    m.w8(L(0xc), age);
    const grp = m.i8(u32(club + 0x60)) > 0 ? F.v(8, u32(club + 0x58), 0x24, 0) : 0;
    m.w32(L(-4), place); m.w32(L(-8), grp);
    let kind = F.c(0xc, 0x00678210, F.c(0x10, REG, null, m.u8(0x00d0d310)), grp, place);
    m.w32(L(0x18), kind);
    if (m.u32(u32(place + 0x14)) === v(8) && v(0x98) === club) { h('6a44'); kind = u32(kind | 0x810000); m.w32(L(0x18), kind); }
    const g0 = g.ebx = c(0x004027d0, club, 0);
    // (the nine zeros are 006861d0's last arguments)
    for (let i = 1; i <= 9; i++) m.w32(L(-4 * i), 0);
    const boss = F.c(0x28, 0x007220b0, vb(m, t));
    g.ebx = place;
    let mark = i32(F.c(0x38, 0x006861d0, p, m.u16(u32(place + 2)), kind, g0, boss, 0, 0, 0, 0, 0, 0, 0, 0, 0));
    m.w32(L(0x14), mark);
    const pos = m.u8(u32(place + 2));
    const idx = status + 2;
    const [, fac, fades, sums] = PAY.find(x => x[0] === 0 || (pos & x[0]));
    h('pay' + fades.toString(16) + ':' + idx);
    m.w32(L(0x18), idx);
    if (idx >= 0 && idx <= 4) {
      f8(0x30, k(sums[idx]));
      if (idx === 3) f8(0x28, k(0x00ae5260));
      if (idx === 4) f8(0x28, k(0x00bfc698));
    }
    let old = fades;
    m.w8(L(0xe), old);
    f8(0x38, k(fac));
    const what = m.i8(u32(place + 0x26));
    const asked = m.i32(u32(place + 8));
    let big = false;
    let pay;
    if (mark >= 0x9c40) m.w32(L(0x20), asked);
    if (mark >= 0x9c40 && i32(-asked) >= Math.trunc(mark / 8)) {
      h('6e73');
      big = true;
      m.w8(L(0xf), 1);
      pay = ftol(((k(0x00bfe1b8) * mark - 1) * mark - asked * k(0x00ab6c28)) * q(0x28));
    } else pay = ftol((mark * k(0x00ab6d28) - asked * k(0x00ab6c28)) * q(0x28));
    if (pay < 1) { h('6ecc'); pay = 1; }
    m.w32(L(0x10), pay);
    const cut = x => { pay = i4(0x10, ftol(x)); };
    // 6f1e, 7031: a young one is worth more by 00723970's mark of him
    const youth = slot => {
      if (age >= 0x1b || mark <= 0x4e20) return;
      const a = i4(slot, i16(c(0x00723970, vb(m, t), p, 1, i32(Math.trunc(mark / 4)))));
      f8(0x40, mark);
      let r = a * k(0x00bfdc58) / q(0x40);
      f8(0x28, q(0x38) + k(0x00af0f60));
      if (!(r < q(0x28))) { h('6f8e'); r = q(0x28); }
      f8(0x28, r);
      if (age === 0x18) { h('6fc4'); r = f8(0x28, r * k(0x00ae87d8) + k(0x00ae5260)); }
      else if (age === 0x19) { h('6fb6'); r = f8(0x28, (r + 1) * k(0x00ab5ec8)); }
      else if (age === 0x1a) { h('6fa8'); r = f8(0x28, r * k(0x00ae5260) + k(0x00ae87d8)); }
      if (big) {
        if (!(r > 1)) { h('6feb'); return; }
        const x = i4(0x20, rate() < 0x3e8 ? 0x3e8 : rate());
        r = i4(0x24, i16(c(0x00754740, club))) / x;
        if (r < 1) { h('715b'); r = 1; }
        else if (r > k(0x00adb570)) { h('7172'); r = k(0x00adb570); }
        r *= q(0x28);
      }
      if (!(r > 1)) { h('71bf'); return; }
      h('718b');
      f8(0x38, q(0x38) * r);
      const z = (r + 1) * k(0x00ab5ec8);
      cut(pay * z);
      mark = i4(0x14, ftol(q(0x40) * z));
    };
    if (what === 1 || what === 2) { h('6f1e'); youth(0x20); }
    else if (what === 3) { h('7031'); cut(pay * k(0x00bfe1b0)); youth(0x24); }
    else if (what === 4) { h('6ee9'); cut(pay * k(0x00ab5ec8)); }
    else if (what === 5) { h('6f01'); cut(pay * k(0x00bfdc18)); old = i8(old + 0xf7); m.w8(L(0xe), old); }
    else if (what === 6) { h('7266'); cut(pay * k(0x00ab6eb0)); }
    if (age > old) {
      h('71d1');
      g.ebx = u32(old);
      i4(0x28, age);
      const d = i4(0x20, age - old);
      f8(0x50, d);
      f8(0x48, 1 / (d * k(0x00ae5260) + k(0x00beda10)));
      f8(0x40, 0);
      if (pv(0xc) > 0x1770) { h('7216'); f8(0x40, i4(0x24, pv(0xc)) * k(0x00bfdc40) - k(0x00ab6d30)); }
      let r;
      if (c(0x00723690, vb(m, p), club, 1, 1) & 0xff) { h('7250'); r = q(0x48) / (q(0x50) * k(0x00adb5d8) + k(0x00afbe08)); }
      else {
        g.ebx = u32(old + 2);
        let low = false;
        if (age > old + 2 && (what === 4 || what === 3)) {
          const s = pv(0x10);
          g.ebx = lo16(g.ebx, s);
          low = s < rate();
        }
        if (low) { h('72ad'); r = (1 - i4(0x28, d - 2) * k(0x00bfd958)) * q(0x48); }
        else { h('72ce'); r = q(0x48); }
      }
      if (what === 5) { h('72db'); mark = i4(0x14, ftol(((1 - q(0x40)) * r + q(0x40)) * mark)); }
      cut(((1 - q(0x40)) * r + q(0x40)) * pay);
      g.ebx = place;
    }
    const abl = i4(0x28, i8(F.v(8, p, 0x100, 1)));
    // (_CIpow(x, 2.0) on a real PC is x * x for these)
    cut((1 - abl * abl * k(0x00bfdc50)) * pay);
    f8(0x30, i4(0x28, ftol(q(0x30) * k(0x00bfdc10) * pay * pay * pay)));
    const low = x => { if (x < q(0x30)) { f8(0x30, x); return true; } return false; };
    if (what === 6) {
      if (rate() > 0x1388) {
        if (i4(0x28, rate() - 0x1388) * k(0x00beda48) + k(0x00bfdbf0) < q(0x30)) {
          h('73c7');
          f8(0x30, i4(0x28, rate() - 0x186a0) + k(0x00bfdbf0));
        }
      } else if (i4(0x28, rate() * 10) < q(0x30)) { h('740e'); f8(0x30, i4(0x28, rate()) * k(0x00adb7d8)); }
    } else if (what === 5) {
      if (rate() > 0x1388) {
        const w = () => i4(0x28, rate() - 0x1388) * k(0x00ab6eb0) + k(0x00adb6e8);
        f8(0x50, w());
        if (w() * q(0x50) < q(0x30)) { h('74a2'); f8(0x50, w()); f8(0x30, w() * q(0x50)); }
      } else {
        f8(0x50, i4(0x28, rate()));
        if (i4(0x28, rate()) * q(0x50) * k(0x00bfe1a8) < q(0x30)) {
          h('752f');
          f8(0x50, i4(0x28, rate()));
          f8(0x30, i4(0x28, rate()) * q(0x50) * k(0x00bfe1a8));
        }
      }
    }
    // no less than his standing asks for
    if (pv(0xc) <= 0x1388) { h('7572'); low(q(0x38) * k(0x00bedac0)); }
    else if (pv(0xc) <= 0x1f40) {
      h('75a5');
      const w = () => i4(0x28, pv(0xc)) * q(0x38) * k(0x00bfe1a0) + k(0x00bfe198);
      if (w() < q(0x30)) { h('75d2'); f8(0x30, w()); }
    } else if (pv(0xc) < 0x2328) {
      h('7608');
      const w = () => (i4(0x28, pv(0xc)) * k(0x00bfcd10) - k(0x00bfe190)) * q(0x38);
      if (w() < q(0x30)) { h('7633'); f8(0x30, w()); }
      f8(0x38, q(0x38) * k(0x00ab6d30));
    } else {
      h('7669');
      f8(0x30, (i4(0x28, pv(0xc) - 0x2328) * k(0x00beeb90) + 1) * q(0x30));
      f8(0x38, q(0x38) * k(0x00adb650));
    }
    const TOP = k(0x00bfe188);
    if (q(0x30) > TOP && idx >= 0 && idx <= 4) { h('76be'); f8(0x30, (q(0x30) - TOP) * k(ABOVE[idx]) + TOP); }
    if (LEAST[age] !== undefined) { if (low(q(0x38) * k(LEAST[age]))) h('77d3'); }
    const MIN = k(0x00bfe148);
    if (q(0x30) > MIN) {
      const x = i4(0x28, i16(c(0x00723970, vb(m, t), p, 2, i32(Math.trunc(mark / 4)))));
      if (x < k(0x00bfe140)) {
        h('7828');
        let r = x * k(0x00b054f0) - k(0x00bfe138);
        if (0 > r) { h('7843'); r = 0; }
        f8(0x30, (q(0x30) - MIN) * r + MIN);
      }
    }
    // a club of few players (vf 0x34, the word +0x60) pays by their number
    if (cv(0x34) !== 0 && m.i16(u32(cv(0x34) + 0x60)) < 0x10) {
      h('7884');
      const n = m.i16(u32(cv(0x34) + 0x60));
      g.ebx = lo16(g.ebx, n);
      let x = Math.trunc(rate() / 500) > n ? Math.trunc(rate() / 500) : m.i16(u32(cv(0x34) + 0x60));
      x = Math.imul(x, 0xa3930);
      m.w32(L(0x1c), x);
      if (x <= 0xf4240) { h('78eb'); x = i4(0x1c, 0xf4240); }
      g.ebx = u32(x);
      if (pv(0xc) > 0x1f40) { h('7901'); x = i4(0x1c, x + Math.imul(pv(0xc) - 0x1f40, 0x2710)); g.ebx = u32(x); }
      if (q(0x30) > x) { h('792e'); f8(0x30, i4(0x28, ftol((1 < q(0x38) ? 1 : q(0x38)) * x))); }
    }
    const id = () => F.v(4, m.u32(u32(club + 0x9c)), 8);
    if (id() === 0x314) {                                          // untested
      const x = q(0x30);
      if (x < k(0x00beda20)) { h('7987'); return u32(ftol(x * (k(0x00beda18) * x * k(0x00af0f60) + k(0x00ae5260)))); }
      h('79ab');
      return u32(ftol(x * k(0x00afbe08)));
    }
    if (id() === 0x301) { h('79d5'); return u32(i4(0x28, ftol(q(0x30) * k(0x00beda10)))); }
    return u32(ftol(q(0x30)));
  });

  // 00759420 (thiscall on a club; a player, a place; ret 8): what it would
  // pay him, by 00696970 of the agent part of whoever deals for it; its vf
  // 0x38 by 1000 when nobody does
  def(0x00759420, 2, 'u32', (R, t, p, place) => {
    const F = frame(R), { m, E, g } = F;
    t = u32(t); p = u32(p); place = u32(place);
    m.w32(u32(E - 4), t);
    F.sv(8, 'ebx'); F.sv(0xc, 'esi'); F.sv(0x10, 'edi');
    g.edi = t;
    const n = m.i8(u32(t + 0x60)), ls = u32(t + 0x58);
    g.ebx = lo(g.ebx, n);
    const grp0 = () => F.v(0x18, ls, 0x24, 0);
    const some = () => {
      if (n > 0) {
        const x = grp0();
        if (x !== 0 && F.c(0x18, 0x0074f5b0, x, 1) !== 0) { h('9447'); return true; }
      }
      m.w8(u32(E - 4), 0);
      g.esi = ls;
      for (let i = 0; i < n; i++) {
        m.w8(u32(E - 4), i);
        const x = F.v(0x18, ls, 0x24, m.u32(u32(E - 4)));
        if (x !== 0 && F.c(0x14, 0x0074f6c0, x) !== 0) { h('9479'); return true; }
      }
      if (n > 0) m.w8(u32(E - 4), n);
      if (m.u32(u32(t + 0xb4)) !== 0) { h('9491'); return true; }
      const me = g.esi = m.u32(0x00d54f94);
      if (me === 0) { h('949b'); return false; }                   // untested
      F.v(0x18, vb(m, me), 0x124, m.u32(u32(t + 0x9c)));
      const x = m.i8(u32(t + 0x60)) > 0 ? grp0() : 0;
      F.v(0x18, vb(m, me), 0x1e4, x);
      if (F.c(0x14, 0x007220b0, vb(m, me)) !== 0) { h('94f4'); return true; }     // untested
      return false;
    };
    let who = 0;
    if (some()) who = F.c(0x18, 0x00756af0, t, 1);
    else {
      const k = m.i8(u32(t + 0x60));
      if (k !== 0 && F.c(0x14, 0x0074f6c0, k > 0 ? grp0() : 0) !== 0) {           // untested
        h('952c');
        who = F.c(0x14, 0x0074f6c0, k > 0 ? grp0() : 0);
      } else { h('9558'); who = m.u32(u32(t + 0xb4)); }
      if (who === 0) { h('9575'); return u32(Math.imul(i16(F.v(0x14, t, 0x38)), 0x3e8)); }
    }
    const a = F.c(0x14, 0x00722030, vb(m, who));
    if (a === 0) { h('9575:b'); return u32(Math.imul(i16(F.v(0x14, t, 0x38)), 0x3e8)); }   // untested
    return F.c(0x20, 0x00696970, a, p, t, place);
  });

  // 00691f00 (thiscall on the scouts; a player, a group or 0, a price or
  // -1, his value or -1, a sum added; ret 0x14; eax dropped by 00645440 at
  // 00645844 and 00645c50): each club of the scouts' list (dword +0x54
  // long, 0x14 bytes each at +0x50) with an open place (0x28 bytes) he
  // would suit: 0068b4b0's score, the price, 006861d0's mark; the place
  // then names him (+0x14) and the club shows its interest
  def(0x00691f00, 5, null, (R, t, p, only, price, worth, more) => {
    const m = R.m, E0 = R.sp;
    m.w32(u32(E0 - 4), R.regs && R.regs.ebp ? R.regs.ebp : 0);
    const A8 = u32((E0 - 4) & ~7);
    const S = u32(A8 - 0xc0);
    const off = seh(R, A8, 0x00a6b418);
    const F = frame(R, S), { g } = F;
    g.ebp = u32(E0 - 4);
    const L = o => u32(S + o);
    const sv = (o, r) => { const v = g[r]; if (v !== undefined && v !== null) m.w32(L(o), v); };
    sv(8, 'ebx'); sv(4, 'esi'); sv(0, 'edi');
    t = u32(t); p = u32(p); only = u32(only); price = i32(price); more = i32(more);
    const K = deep(F, 4, p), c = K.c, v = K.v, pv = K.pv, al = K.al;
    const w4 = (o, x) => { m.w32(L(o), x); return i32(x); };
    const r4 = o => m.i32(L(o));
    const b1 = (o, x) => m.w8(L(o), x);
    const rb = o => m.i8(L(o));
    w4(0x1c, t); w4(0x48, 0); w4(0x54, -1); w4(0x64, 0);
    for (const o of [0x90, 0x84, 0x78]) { w4(o, DATE_VT); m.w16(L(o + 6), 0x76c); m.w16(L(o + 4), 0); }
    w4(0xbc, 0); b1(0xbc, 2);
    g.esi = p; g.edi = 0;
    w4(0x5c, 0); w4(0x30, 0); w4(0x2c, -0x186a0); w4(0x70, 0); w4(0x4c, 0);
    let mine = 0;                       // his own club
    let con = 0;                        // his contract
    if (c(0x00723c90, vb(m, p)) !== 0) {
      mine = c(0x0074d2e0, c(0x00723c90, vb(m, p)));
      w4(0x6c, mine);
      if (mine !== 0) {
        w4(0x4c, m.i8(u32(mine + 0x60)) > 0 ? K.ov(u32(mine + 0x58), 0x24, 0) : 0);
        g.ebx = m.u32(vb(m, p));
        con = v(0xe4, c(0x00723c90, vb(m, p)));
        w4(0x70, con);
        w4(0x48, i32(worth) !== -1 ? worth : c(0x0076aa90, p, 1));
      }
    } else { h('203c'); w4(0x6c, 0); }

    // the club i: false when nobody can want the player any more (2ff3)
    const club = i => {
      const ls = m.u32(m.u32(u32(t + 0x64)));
      const cl = g.ebx = i < m.i32(u32(ls + 8)) ? K.ov(ls, 0x24, i) : 0;
      w4(0x18, cl); b1(0x2b, 1);
      if (cl === 0) return true;                                   // untested
      const grp = g.edi = m.i8(u32(cl + 0x60)) > 0 ? K.ov(u32(cl + 0x58), 0x24, 0) : 0;
      w4(0x24, grp);
      if (only !== 0 && only !== grp) return true;                 // untested
      if (grp === 0 || m.u32(u32(cl + 0xd0)) === 0 || m.u32(u32(cl + 0x9c)) === 0) return true;
      let boss = 0;
      if (c(0x0074f5b0, grp, 1) !== 0) boss = c(0x00722010, vb(m, c(0x0074f5b0, grp, 1)));
      w4(0x38, boss);
      const at0 = i32(i * 0x14);
      const rec = () => u32(m.u32(u32(t + 0x50)) + at0);
      w4(0x74, at0);
      if (m.u8(rec()) === 0xff) return true;
      if (c(0x00723c90, vb(m, p)) === grp) { h('2132'); return true; }
      if ((al(0x00754900, cl, p)) === 0) {
        if (al(0x00723690, vb(m, p), cl, 1, 1)) { h('215a'); return true; }
        h('2160');
        b1(0x2b, 0);
      }
      // the days to the club's two dates
      const cal = g.ebx = c(0x006c02f0, m.u32(u32(t + 0x6c)), grp);
      w4(0x9c, cal);
      let d = c(0x00806b70, cal, L(0xa0), grp, vb(m, p), 0, 0, 0, 1);
      m.w16(L(0x8a), m.u16(u32(d + 6))); m.w16(L(0x88), m.u16(u32(d + 4)));
      w4(0xa0, DATE_VT);
      d = c(0x00806b70, cal, L(0xa8), grp, vb(m, p), 1, 0, 0, 1);
      m.w16(L(0x7e), m.u16(u32(d + 6))); m.w16(L(0x7c), m.u16(u32(d + 4)));
      w4(0xa8, DATE_VT);
      w4(0x98, c(0x00975770, L(0x84), TODAY));
      w4(0x8c, c(0x00975770, L(0x78), TODAY));
      const like = c(0x007237a0, vb(m, p), boss === 0 ? 0 : vb(m, boss), 1);
      g.ebx = like;
      w4(0x50, like);
      if (al(0x00723690, vb(m, p), cl, 1, 1)) {
        if (boss === 0) { h('2284'); return true; }
        if (i16(like) <= m.i16(u32(grp + 0x48)) && mine !== 0) {
          g.ebx = m.u32(u32(mine + 0x9c));
          if (g.ebx !== c(0x0074d2f0, grp)) {
            h('22a9');
            const x = m.i16(u32(grp + 0x48));
            g.ebx = lo16(g.ebx, x);
            const y = i32(i8(K.ov(boss, 0x5c)) * 0x32 + x);
            if (m.i16(L(0x50)) < 0x1194 - Math.trunc(y / 3)) { h('22dd'); return true; }
          }
        }
      }
      // 1: lent for the season, 2: for the last month
      const lend = () => {
        if (pv(0x68) & 0xff) return 0;
        if (price > -1 || m.i32(u32(E0 + 0x10)) > -1 || mine === 0) return 0;   // (the slot: 00692a69 fills it in)
        g.ebx = con;
        if (con === 0) return 0;
        const lg = m.u32(u32(grp + 0x30));
        if (lg !== 0 && (K.ov(lg, 0x60) & 0xff) === 0 && i16(c(0x00762880, con, L(0x78), 0)) > 0xb4) { h('2345'); return 1; }
        if (lg === 0) return 0;
        if ((K.ov(lg, 0x1c, 1) & 0xff) === 0) {
          const n = g.ebx = v(0x60);
          if (c(0x0074d2f0, grp) !== n) return 0;
        }
        g.edi = lg;
        if (i8(K.ov(lg, 0x60)) <= 0) return 0;
        const x = i16(c(0x00762880, r4(0x70), L(0x78), 0));
        b1(0x11, 2);
        if (x > 0x1e) { h('23a3'); return 2; }
        return 0;
      };
      const loan = lend();
      b1(0x11, loan);
      if (v(0x154) & 0xff) { h('23c0'); return false; }
      const who = vb(m, p);
      if (m.u8(u32(who + 0x10)) & 1) return false;                 // untested
      g.edi = who; g.ebx = rec();
      if (c(0x00678670, t, rec(), who) !== 0) { h('23f3'); return true; }     // untested
      if (c(0x006786b0, t, rec(), who) !== 0) { h('2406'); return true; }
      b1(0x23, c(0x00754400, cl));
      w4(0x50, 0);
      for (let j = 0; j < m.i8(u32(rec() + 1)); j++) {
        w4(0x50, j);
        if (open(cl, grp, u32(m.u32(u32(rec() + 4)) + 0x28 * j), loan)) return true;
      }
      w4(0x50, Math.max(0, m.i8(u32(rec() + 1))));
      return true;
    };

    // one open place q of the club
    const open = (cl, grp, q, loan) => {
      const what = m.i8(u32(q + 0x26));
      g.edi = q;
      const buy0 = m.i16(L(0x98)) < 0x5a && rb(0x2b) !== 0;
      b1(0x10, buy0 ? 1 : 0);
      let lent = loan > 0 && m.i16(L(0x8c)) < 0x5a && what <= 4;
      g.ebx = lo(g.ebx, lent ? 1 : 0);
      const setLent = x => { lent = x; g.ebx = lo(g.ebx, x ? 1 : 0); b1(0xf, x ? 1 : 0); };
      setLent(lent);
      b1(0x13, 0); b1(0x12, 0); b1(0x2a, 0);
      b1(0x22, c(0x006797e0, 0, q));
      if (!buy0 && !lent) return;
      if (m.i32(u32(q + 0x20)) > -1) return;
      const had = m.i32(u32(q + 0x14));
      if (had > -1 && had === m.i32(u32(q + 0x1c))) return;
      if (al(0x00722520, 0, m.u8(q)) === 0) return;
      if (al(0x00728920, p, m.u16(u32(q + 2))) === 0) return;
      if (what === 5 && i8(v(0x28, 0)) > 0x17) { h('2515'); return; }
      const calm = m.u32(u32(t + 0x6c));
      if (lent) {
        h('2523');                                                 // untested
        if (al(0x006c1920, calm, vb(m, p), grp) === 0xff) { h('2543'); setLent(false); }
        else {
          const pay = g.ebx = m.u32(u32(r4(0x70) + 0x10));
          w4(0x14, vb(m, p));
          let x = i32(K.ov(m.u32(u32(cl + 0xd0)), 0x20, r4(0x14), 1, m.u8(u32(q + 0x26))));
          x = pay !== 0 ? Math.trunc(i32(Math.imul(x, 0x64)) / i32(pay)) : 0x64;
          x = Math.trunc(i32(x + 5) / 10) * 10;
          if (x > 0x64) x = 0x64;
          w4(0x14, x);
          let ok;
          if (loan === 1) {
            const a = Math.trunc(i32(c(0x0076aa90, p, 1)) / 4);
            g.ebx = u32(a);
            let y = Math.trunc(i32(c(0x00759420, cl, p, q)) / 2);
            if (a < y) y = a;
            if (y >= m.i32(u32(q + 0xc))) y = m.i32(u32(q + 0xc));
            ok = al(0x006c1460, calm, grp, r4(0x4c), p, q, r4(0x14), y, i32(y * 3)) !== 0;
          } else ok = al(0x006c0e30, calm, grp, r4(0x4c), p, q, x) !== 0;
          if (ok) ok = al(0x006caf50, 0, grp, vb(m, p), 3, 1) !== 0;
          setLent(ok);
        }
      }
      const kind = m.u8(u32(q + 0x26));
      const s1 = w4(0x58, c(0x0068b4b0, p, cl, 0, kind, 0, 0));
      const s2 = w4(0x60, lent ? c(0x0068b4b0, p, cl, 1, kind, 0, 0) : -0x7d1);
      if (s1 < -0x7d0) {
        if (s2 < -0x7d0) { h('26c1'); return; }
        b1(0x10, 0);
      } else if (lent && s2 < -0x7d0) b1(0xf, 0);
      const st = rb(0x23), sh = rb(0x22);

      // may he be bought (the byte 0x10): his price, or an exchange (0x13)
      const mark = other => c(0x006861d0, other, m.u16(u32(q + 2)), r4(0x54), grp, bossOf(other), 0, 0, 0, 0, 0, 0, 0, 0, 0);
      const bossOf = other => {
        void other;
        if (c(0x0074f5b0, grp, 1) !== 0) return c(0x0074f5b0, grp, 1);
        h('29fe');
        return c(0x00756af0, cl, 1);
      };
      const sum = () => i32(m.i32(u32(q + 0xc)) + more);
      const swap = () => al(0x006c6d40, calm, vb(m, p), grp, L(0x47), L(0x90), L(0x64)) !== 0 && r4(0x64) <= sum();
      // a star of a big club: 006861d0's mark against 00678810's
      const star = () => {
        if (price !== -1) return false;                            // untested
        if (st === 2) {
          if (sh !== 2) {
            const x = Math.trunc(i16(c(0x00754570, cl)) / 2) + 0x1388;
            g.ebx = u32(x);
            if (i16(pv(0xc)) <= x && i16(pv(0xc)) <= 0x1b58) return false;
          }
        } else if (st === 1) {
          if (i16(pv(0xc)) <= 0x1f40 && m.i32(u32(q + 0x14)) !== -1) return false;
        } else return false;
        if (what > 2) return false;
        g.ebx = cl;
        const near = (k, add) => {
          const x = w4(0x14, i16(c(0x00756600, cl, p, k, c(0x007595b0, cl, vb(m, p), 1))));
          return x <= Math.trunc(i16(c(0x00754570, cl)) / 100) + add;
        };
        if (near(1, 0x32) && near(2, 0x4b)) { h('2804'); return false; }
        const y = i16(c(0x00754570, cl));
        if (Math.trunc(Math.imul(m.i8(u32(m.u32(u32(cl + 0x9c)) + 0xa7)) + 0x14, y) / 40) <= 0x1388) { h('2841'); return false; }
        const pay = w4(0x14, c(0x00759420, cl, p, q));
        if (r4(0x48) * f64(m, 0x00ae87d8) > pay) { h('2869'); return false; }
        h('286f');
        g.ebx = grp;
        w4(0x54, c(0x00678210, t, grp, q));
        w4(0x34, mark(p));
        b1(0x2a, 1);
        const r = r4(0x34) >= i32(c(0x00678810, grp, 1, 0));
        b1(0x12, r ? 1 : 0);
        return r;
      };
      const buy = () => {
        if (r4(0x58) < -0x7d0) { h('26eb'); return false; }
        if (star()) { h('29b7:star'); return rb(0x10) !== 0; }
        g.ebx = grp;
        const y = w4(0x14, Math.max(price, sum()));
        w64(m, L(0x38), r4(0x48) * f64(m, 0x00ae87d8));
        if (f64(m, L(0x38)) <= y) {
          const z = w4(0x14, c(0x00679bd0, t, p, kind, m.u16(u32(q + 2))));
          if (z >= f64(m, L(0x38))) { h('2951'); return rb(0x10) !== 0; }
          h('2953:b');
        } else h('2953');
        if (price !== -1 || sh === 2 || (sh === 1 && st >= 0) || !swap()) { h('29ab'); b1(0x10, 0); return false; }
        h('29b2');
        b1(0x13, 1);
        return rb(0x10) !== 0;
      };
      if (!buy() && rb(0xf) === 0) { h('29c5'); return; }
      g.ebx = grp;
      if (rb(0x2a) === 0) {
        w4(0x54, c(0x00678210, t, grp, q));
        w4(0x34, mark(p));
      }
      if (r4(0x34) < m.i32(u32(q + 4))) { h('2a39'); return; }
      const least = w4x => f64(m, 0x00bfdf08) * w4x;
      if (rb(0x10) !== 0) {
        h('2a4b');
        w4(0x38, c(0x00759420, cl, p, q));
        if (m.i32(u32(E0 + 0x10)) === -1) m.w32(u32(E0 + 0x10), c(0x0076aa90, p, 1));
        if (rb(0x13) === 0) {
          const offer = () => {
            if (rb(0x12) !== 0) {
              const a = i16(c(0x00754570, cl));
              g.ebx = u32(a);
              return w4(0x14, Math.trunc(Math.imul(a, i16(c(0x00754570, cl))) / 3));
            }
            return w4(0x14, Math.max(price, sum()));
          };
          const lim = least(r4(0x38));
          const x = offer();
          const y = lim < x ? lim : offer();
          if (m.i32(u32(E0 + 0x10)) > y) {
            h('2b3e');
            if (rb(0xf) === 0) return;
            b1(0x10, 0);
          }
        }
        if (al(0x006cd820, calm, vb(m, p), grp, q, L(0x83)) === 0xff) {
          h('2b78');                                               // untested
          if (rb(0xf) === 0) return;
          b1(0x10, 0);
        }
      } else { h('2b8b'); w4(0x38, 0); }                           // untested
      if (rb(0xf) !== 0 && loan === 1) {                           // untested
        const a = g.ebx = r4(0x48);
        if (Math.trunc(a / 4) > m.i32(u32(q + 0xc)) || a > i32(c(0x00759420, cl, p, q))) { h('2bc7'); b1(0xf, 0); }
      }
      if (rb(0x10) === 0 && rb(0xf) === 0) { h('2bda'); return; }  // untested
      // the mark less a part by the days left
      const days = m.i16(L(rb(0x10) !== 0 ? 0x98 : 0x8c));
      const mk = r4(0x34);
      const now = w4(0x34, mk + Math.trunc(Math.imul(Math.trunc(days / -3), mk) / 100));
      g.ebx = u32(now);
      const n = r4(0x5c);
      if (n > 0xa) {                                               // untested
        const s = rb(0x10) !== 0 ? r4(0x58) : r4(0x60);
        if (i32(s + s) < i32(Math.trunc(r4(0x30) / n) + r4(0x2c))) { h('2c4f'); return; }
      }
      if (rb(0x13) !== 0) {                                        // untested
        if ((sh === 2 || (sh === 1 && st >= 0)) && r4(0x9c) !== 0 && al(0x008092f0, r4(0x9c), grp, vb(m, p), L(0x90)) === 0) {
          b1(0x10, 0);
          if (rb(0xf) === 0) { h('2d13'); return; }
        }
      } else if (sh !== 2 && !(sh === 1 && st >= 0) && swap()) { h('2cbb'); b1(0x13, 1); }
      else if (rb(0x10) !== 0 && mine !== 0 && rb(0x12) === 0) {
        h('2d33');
        const z = w4(0x14, c(0x00680150, p, mine, cl, 0, 1, 1));
        if (least(r4(0x38)) < z) { h('2d5f'); return; }
      }
      // whoever the place names already
      let was = 0;
      const id = m.i32(u32(q + 0x14));
      if (id !== -1 && c(0x004047b0, 0x00d54ec8, id) !== 0) {
        const o = g.ebx = c(0x00722050, c(0x004047b0, 0x00d54ec8, m.u32(u32(q + 0x14))));
        w4(0x14, o);
        if (o === 0) { h('2da1'); return; }                        // untested
        for (let i = 1; i <= 9; i++) m.w32(L(-4 * i), 0);
        const b = F.c(0x2c, 0x0074f5b0, grp, 1);
        const y = i32(c(0x006861d0, o, m.u16(u32(q + 2)), r4(0x54), grp, b, 0, 0, 0, 0, 0, 0, 0, 0, 0));
        if (r4(0x34) <= y && m.u8(u32(q + 0x25)) !== 2) { h('2ddf'); return; }
        h('2e0c');                                                 // untested
        was = o;
      }
      w4(0x5c, r4(0x5c) + 1);
      m.w32(u32(q + 0x14), m.u32(u32(vb(m, p) + 8)));
      m.w16(u32(q + 0x10), 0);
      const nat = m.u32(u32(cl + 0x9c));
      if (nat !== 0 && m.u8(u32(nat + 0xbf)) === 0) { h('2f37'); m.w16(u32(q + 0x10), 0xd); }
      const onLoan = rb(0xf) !== 0 && rb(0x10) === 0;
      const s = onLoan ? r4(0x60) : r4(0x58);
      w4(0x30, r4(0x30) + s);
      if (s > r4(0x2c)) w4(0x2c, s);
      const say = (code, x) => { m.w8(u32(q + 0x25), code); if (x !== undefined) m.w32(u32(q + 0xc), x); };
      if (onLoan) { h('2f4d'); m.w8(u32(q + 0x24), loan); if (was !== 0) say(3, 0); else say(3); }   // untested
      else {
        m.w8(u32(q + 0x24), 0);
        if (rb(0x12) !== 0) { h('2f92'); say(1, r4(0x38)); }       // untested
        else if (rb(0x13) !== 0) { h('2fa4'); say(5, 0); }         // untested
        else { h('2fad'); say(4, Math.min(sum(), r4(0x38))); }
      }
      if (was !== 0) {                                             // untested
        m.w32(u32(q + 0x18), m.u32(u32(vb(m, was) + 8)));
        g.edi = t; g.ebx = cl;
        c(0x0067b830, t, vb(m, was), cl);
      }
      c(0x00685620, t, vb(m, p), cl);
      return true;                                                 // on to the next club
    };

    // the index S+0x68 is set to 0 first and stored after the increment
    // (00692fe9), so it is the count when the loop runs out
    w4(0x68, 0);
    for (let i = 0; i < m.i32(u32(t + 0x54));) { if (!club(i)) break; i++; w4(0x68, i); }
    off();
    return 0;
  });

  // 007e35c0 (vf 0xe8 .. of a league's settings; out; ret 4): the date the
  // first of its rounds (0x48, each with moves of 4 bytes) begins: the
  // earliest of the round's date and its moves'; the null date without one
  def(0x007e35c0, 1, 'u32', (R, t, out) => {
    const F = frame(R), { m, E, g } = F;
    t = u32(t); out = u32(out);
    const off = seh(R, E, 0x00a7be80);
    F.sv(0x3c, 'ebx'); F.sv(0x40, 'esi');
    m.w32(u32(E - 0x34), 0);
    for (const o of [0x24, 0x30]) {
      m.w32(u32(E - o), 0x00add61c); m.w16(u32(E - o + 6), 0x76c); m.w16(u32(E - o + 4), 0); m.w8(u32(E - o + 8), 0);
    }
    m.w32(u32(E - 4), 1);
    let day = 0, year = 0x76c;
    g.esi = 0; g.ebx = 0x76c;
    if (m.u8(u32(t + 0x50)) !== 0) {
      F.sv(0x44, 'edi');
      m.w32(u32(E - 0x4c), 0x007e363c);
      const q = g.edi = F.v(0x4c, u32(t + 0x48), 0x24, 0);
      if (q !== 0) {
        h('3653');
        day = m.i16(u32(q + 4)); year = m.u16(u32(q + 6));
        let part = m.i8(u32(q + 8));
        F.sv(0x48, 'ebp');
        const best = () => { m.w16(u32(E - 0x1e), year); m.w16(u32(E - 0x20), day); m.w8(u32(E - 0x1c), part); };
        best();
        const n = () => m.i8(u32(q + 0x10));
        if (m.u32(u32(q + 0xc)) !== 0 && n() > 0) {
          m.w8(u32(E - 0x35), 0);
          for (let i = 0; i < n(); i++) {
            const x = g.esi = u32(m.u32(u32(q + 0xc)) + 4 * i);
            m.w8(u32(E - 0x28), part); m.w16(u32(E - 0x2a), year); m.w16(u32(E - 0x2c), day);
            const d = F.c(0x54, 0x00995c20, u32(E - 0x30), u32(E - 0x18), m.i8(u32(x + 1)));
            // (what 00995c20 and 009761a0 leave: esi, the days, ebp: see 008183b0)
            m.w32(u32(E - 0x7c), x); m.w32(u32(E - 0x88), u32(E - 0x30));
            m.w32(u32(E - 0x80), m.i8(u32(x + 1)) & 0xffff);
            if (g.ebp !== undefined && g.ebp !== null) m.w32(u32(E - 0x8c), u32((g.ebp & ~0xffff) | (year & 0xffff)));
            const y1 = m.u16(u32(d + 6)), d1 = m.i16(u32(d + 4));
            m.w16(u32(E - 0x2a), y1); m.w16(u32(E - 0x2c), d1); m.w8(u32(E - 0x28), m.u8(u32(d + 8)));
            const hm = m.i16(u32(x + 2));
            m.w32(u32(E - 0x18), DATE_VT);
            const p1 = hm < 0x258 ? 0 : i8(Math.trunc((hm % 0x64) / 15) + (Math.trunc(hm / 0x64) << 2) - 0x17);
            m.w8(u32(E - 0x28), p1);
            if (year > y1 || (year === y1 && (day > d1 || (day === d1 && part > p1)))) { h('3746'); year = y1; day = d1; part = p1; best(); }
            m.w8(u32(E - 0x35), i + 1);
          }
        } else if (m.u32(u32(q + 0xc)) !== 0) m.w8(u32(E - 0x35), 0);
      } else h('3642');                                            // untested
    } else h('3620');                                              // untested
    m.w16(u32(out + 6), year); m.w16(u32(out + 4), day);
    off();
    m.w32(out, DATE_VT);
    return out;
  });

  // 0079a510 (vf 0x168 of a player who is staff too: 0079a520 on the whole
  // object): the figure 0x40 of the object 0xdc before it
  def(0x0079a510, 0, 'u32', (R, t) => u32(at(R, R.sp, 0x0079a520, u32(t - R.m.i32(u32(t - 4))))));

  // 007b5420 (vf 0x40 of a competition; al): has it reached the last round
  // its table (vf 0x100, byte +6 of the dword +0x28) counts
  def(0x007b5420, 0, 'u8', (R, t) => {
    const F = frame(R), { m, g } = F;
    t = u32(t);
    F.sv(4, 'esi'); g.esi = t;
    if (F.v(8, t, 0x100) === 0) { h('5467'); return 0; }           // untested
    if (m.u32(u32(F.v(8, t, 0x100) + 0x28)) === 0 || m.u32(u32(t + 0x4c)) === 0) { h('5467:b'); return 0; }
    F.sv(8, 'ebx');
    const n = m.i8(u32(m.u32(u32(F.v(0xc, t, 0x100) + 0x28)) + 6));
    g.ebx = lo(g.ebx, n);
    return i8(F.v(0xc, t, 0x60)) <= n ? 1 : 0;
  });

  // 007b7140 (thiscall on a competition; a date or 0 = today; ret 4; al): is
  // the date inside its season (vf 0xe8 .. vf 0xec)
  def(0x007b7140, 1, 'u8', (R, t, d) => {
    const F = frame(R), { m, E, g } = F;
    t = u32(t);
    const off = seh(R, E, 0x00a79c80);
    F.sv(0x20, 'ebx'); F.sv(0x24, 'esi'); F.sv(0x28, 'edi');
    g.edi = d = u32(d) || TODAY; g.esi = t;
    const A = u32(E - 0x1c), B = u32(E - 0x14);
    for (const x of [A, B]) { m.w32(x, DATE_VT); m.w16(u32(x + 6), 0x76c); m.w16(u32(x + 4), 0); }
    m.w32(u32(E - 4), 1);
    const a = F.v(0x34, t, 0xe8, A, u32(-1)) & 0xff;
    g.ebx = lo(g.ebx, a);
    const b = F.v(0x34, t, 0xec, B, u32(-1)) & 0xff;
    let r = 0;
    if (a !== 0 && b !== 0) {
      const y = m.u16(u32(d + 6)), y0 = m.u16(u32(A + 6));
      if (y > y0 || (y === y0 && m.i16(u32(d + 4)) >= m.i16(u32(A + 4)))) {
        h('71e7');
        r = F.c(0x30, 0x00650690, d, B) & 0xff ? 1 : 0;
      }
    } else h('720d');
    off();
    return r;
  });

  // 004fd760 (thiscall on a club; a group; ret 4; al): its place in the
  // club's list (+0x5c, the byte +0x60 long), -1 when it is not there. The
  // comparison is the virtual 006179c0 on a local {00af2fa4, the argument}.
  def(0x004fd760, 1, 'u8', (R, t, grp) => {
    const F = frame(R), { m, E, g } = F;
    t = u32(t);
    F.sv(0xc, 'esi'); g.esi = t;
    m.w32(u32(E - 4), u32(E + 4));
    m.w32(u32(E - 8), 0x00af2fa4);
    if (m.u32(u32(t + 0x5c)) === 0) { h('d77d'); return 0xff; }    // untested
    F.sv(0x10, 'ebx'); F.sv(0x14, 'edi');
    const n = m.i8(u32(t + 0x60));
    for (let i = 0; i < n; i++) {
      const at4 = u32(m.u32(u32(t + 0x5c)) + 4 * i);
      m.w32(u32(E - 0x18), at4);
      if (m.u32(at4) === u32(grp)) { h('d7bb'); return i & 0xff; }
    }
    h('d7af');
    return 0xff;
  });

  // 0076fb90 (thiscall on a loan place; the id +4): the club of the person
  // with that id (their vf 0x90 .. by 007220b0), of none: 007220b0 on 0
  const personOf = (F, o, id) => {
    const { m } = F;
    let k = m.u32(0x00d54efc);
    if (id < m.i32(u32(k + 0x14))) k = u32(k + 0xc);
    else { k = m.u32(k); if (id >= m.i32(u32(k + 8))) return 0; }
    return F.v(o + 4, k, 0x24, id);
  };
  def(0x0076fb90, 0, 'u32', (R, t) => {
    const F = frame(R), id = F.m.i32(u32(t + 4));
    if (id === -1) { h('fb98'); return 0; }
    return F.c(0, 0x007220b0, personOf(F, 4, id));
  });

  // 0076fbd0 (thiscall on a list of three loan places, ids at +8, 0xc
  // apart; a club; ret 4): the ids of those no longer there become -1
  def(0x0076fbd0, 1, null, (R, t, club) => {
    const F = frame(R), { m, g } = F;
    F.sv(4, 'ebx'); F.sv(8, 'ebp'); F.sv(0xc, 'esi'); F.sv(0x10, 'edi');
    g.ebp = u32(club);
    for (let i = 0; i < 3; i++) {
      const at4 = g.edi = u32(t + 8 + 0xc * i);
      g.ebx = 3 - i;
      const id = m.i32(at4);
      if (id <= -1) continue;
      const q = g.esi = personOf(F, 0x14, id);
      if (q !== 0 && F.c(0x14, 0x00722010, q) !== 0 && F.v(0x14, q, 0x90) !== 0
        && m.u32(u32(F.v(0x14, q, 0x90) + 0x1c)) === g.ebp) continue;
      h('fc3d');
      m.w32(at4, 0xffffffff);
    }
    return 0;
  });

  // 00770460 (thiscall on a person's staff part; a group, out; ret 8; al):
  // out = whom the person is lent to the group's club for, the byte +8 of
  // that place; else 007220b0 of the person and 1
  def(0x00770460, 2, 'u8', (R, t, grp, out) => {
    const F = frame(R), { m, g } = F;
    F.sv(4, 'ebx'); F.sv(8, 'ebp'); F.sv(0xc, 'esi'); F.sv(0x10, 'edi');
    t = g.esi = u32(t);
    const own = F.c(0x14, 0x007220b0, vb(m, t));
    g.edi = grp = u32(grp); g.ebp = out = u32(out);
    m.w32(out, own);
    if (grp === 0) return 1;                                       // untested
    for (const [slot, list] of [[0x90, 0xd8], [0x84, 0x100]]) {
      if (F.v(0x14, vb(m, t), slot) === 0) continue;
      const club = g.ebx = m.u32(u32(grp + 0x1c));
      if (m.u32(u32(F.v(0x14, vb(m, t), slot) + 0x1c)) !== club) continue;
      const i = i8(F.c(0x18, 0x004fd760, club, grp));
      g.ebx = lo(g.ebx, i);
      if (i <= 0 || i >= 3) { h('0584'); return 1; }
      h('04e0');
      F.c(0x18, 0x0076fbd0, u32(t + list), m.u32(u32(grp + 0x1c)));
      const x = g.esi = u32(t + list + 4 + 0xc * i);
      if (m.u8(u32(x + 8)) === 0) { h('0503'); m.w32(out, F.c(0x14, 0x0076fb90, x)); }
      return m.u8(u32(x + 8));
    }
    h('0584:b');
    return 1;
  });

  // 00633730 (thiscall, this not used): one club
  // in seven: the players' word of vf 0x174 goes up or down by 0 or 1 by
  // the mood of the leaders (vf 0x108 as weight), the manager's vf 0x64,
  // the club's results in its league and its byte +0x110
  def(0x00633730, 0, 'u32', (R, t) => {
    const F = frame(R), { m, E, g } = F;
    const L = o => u32(E - o);
    const all = m.u32(0x00d54edc);
    const total = m.i32(u32(m.u32(all) + 8));
    m.w32(L(0xa8), all); m.w32(L(0xa4), total); m.w32(L(0xac), 0);
    if (total <= 0) return u32(total);                             // never
    F.sv(0xd4, 'ebx'); F.sv(0xd8, 'ebp'); F.sv(0xdc, 'esi'); F.sv(0xe0, 'edi');
    const pv = (p, s, ...a) => F.v(0xe4 + 4 * a.length, p, s, ...a);
    const v = (p, s, ...a) => F.v(0xe4 + 4 * a.length, vb(m, p), s, ...a);
    const one = i => {
      const lst = m.u32(all);
      if (i >= m.i32(u32(lst + 8))) return;                        // never
      const club = g.edi = pv(lst, 0x24, u32(i));
      g.ebx = 0;
      m.w32(L(0xc8), club);
      if (club === 0) return;                                      // untested
      if (F.rnd(0xe8, 7) !== 0) return;
      h('3794');
      let n = 0, sum = 0, w = 0;
      m.w32(L(0xd0), 0); m.w32(L(0xb8), 0); m.w32(L(0xc4), 0); m.w32(L(0xcc), 0);
      const groups = () => m.i8(u32(club + 0x60));
      // each player of each group who can play (vf 0x144, 0x68, 0x6c all 0)
      const each = (inEbx, start, f) => {
        for (let k = 0; ;) {
          if (inEbx) g.ebx = u32(k);
          const p = g.esi = pv(u32(start + 0x5c), 0x24, u32(k));
          if (p !== 0 && (v(p, 0x144) & 0xff) === 0 && (pv(p, 0x68) & 0xff) === 0 && (pv(p, 0x6c) & 0xff) === 0) f(p, k);
          k++;
          m.w32(L(0xc0), k);
          if (!(i16(k) < m.i16(u32(start + 0x64)))) break;
        }
      };
      if (groups() > 0) {
        for (let gi = 0; ;) {
          const grp = i8(gi) >= groups() ? 0 : pv(u32(club + 0x58), 0x24, u32(gi));
          if (i8(gi) < groups()) g.ebp = grp;
          if (grp !== 0) {
            g.ebx = 0;
            m.w32(L(0xc0), 0);
            if (m.i16(u32(grp + 0x64)) > 0) {
              each(true, grp, (p, k) => {
                const con = g.edi = v(p, 0xe4, grp);
                if (con !== 0) {
                  const md = m.i8(u32(con + 0x30));
                  g.ebx = lo(k, md);
                  w += i8(pv(p, 0x108));
                  m.w32(L(0xc4), w);
                  sum = i32(sum + i8(pv(p, 0x108)) * md);
                  m.w32(L(0xb8), sum);
                  n++;
                  m.w32(L(0xd0), n);
                }
                g.edi = club;
              });
            }
          }
          gi++;
          g.ebx = u32(gi);
          m.w32(L(0xcc), gi);
          if (!(i16(gi) < groups())) break;
        }
      }
      if (n < 0x10) { h('38b9'); w += (0x10 - n) * 10; m.w32(L(0xc4), w); }
      let lead = -0x32, form = 0;
      m.w32(L(0xb0), lead); m.w32(L(0xd0), 0);
      const man = g.esi = F.c(0xe4, 0x00753030, club);
      if (man !== 0 && F.c(0xe4, 0x00722010, vb(m, man)) !== 0) {
        h('38fe');
        lead = i8(pv(man, 0x64)) * 3 - 0x32;
        m.w32(L(0xb0), lead);
      }
      const first = () => (groups() > 0 ? pv(u32(club + 0x58), 0x24, 0) : 0);
      const league = () => {
        g.esi = u32(club + 0x58);
        if (pv(u32(club + 0x58), 0x24, 0) === 0) return;           // untested
        if (pv(club, 0x34) === 0) return;
        if ((pv(pv(club, 0x34), 0x1c, 1) & 0xff) === 0) return;
        h('395a');
        const lg = g.ebx = pv(club, 0x34);
        const s = g.ebx = pv(lg, 0x110, first());
        if (s !== 0) {
          const pos = g.esi = F.c(0xec, 0x007c3e50, s, first(), 0);
          if (pos !== 0) {
            h('39b5');
            // four pairs of numbers of the table: weights -5, -3, 3, 5
            const dates = (...o) => { for (const x of o) m.w32(L(x), DATE_VT); };
            const get = (addr, a, b, wt, ...o) => {
              const x = g.ebx = F.c(0xe8, addr, pos, L(a));
              const y = F.c(0xe8, addr, pos, L(b));
              form = i32(form + Math.imul(Math.imul(m.u32(y), m.u32(x)), wt));
              g.edi = u32(form);
              g.ebp = DATE_VT;
              dates(...o);
            };
            get(0x00414590, 0x78, 0x50, -5, 0x44, 0x4c, 0x6c, 0x74);
            get(0x004232e0, 0xa0, 0x28, -3, 0x1c, 0x24, 0x94, 0x9c);
            get(0x00423290, 0x64, 0x8c, 3, 0x80, 0x88, 0x58, 0x60);
            get(0x00423240, 0x14, 0x3c, 5, 0x30, 0x38, 8, 0x10);
            g.edi = club;
            m.w32(L(0xd0), form);
          }
        }
        const x = m.i8(u32(club + 0x110));
        form = i32(form + Math.abs(x) * x * 3);
        form = form < -0x64 ? -0x64 : form > 0x64 ? 0x64 : form;
        m.w32(L(0xd0), form);
      };
      if (groups() > 0) league();
      g.ebx = 0;
      m.w32(L(0xcc), 0);
      if (groups() <= 0) return;
      for (let gi = 0; ;) {
        if (i8(gi) < groups()) {
          const grp = g.edi = pv(u32(club + 0x58), 0x24, u32(gi));
          m.w32(L(0xbc), grp);
          if (grp !== 0) {
            m.w32(L(0xc0), 0);
            if (m.i16(u32(grp + 0x64)) > 0) {
              each(false, grp, p => {
                const con = v(p, 0xe4, grp);
                if (con === 0) return;
                const x = i32(m.i8(u32(con + 0x30)) + i32(sum / w) + form + lead);
                g.edi = u32(x);
                const r = F.rnd(0xe8, 0xc8) - 0x64;
                g.ebp = u32(r);
                const turn = sign => {
                  const d = g.ebx = u32(F.rnd(0xe8, 2));
                  g.edi = m.u32(p);
                  const a = pv(p, 0x174);
                  pv(p, 0x190, lo(a, a + sign * d));
                };
                if (F.rnd(0xe8, x) > r) { h('3be1'); turn(1); }
                else {
                  let down = true;
                  if (i8(pv(p, 0x174)) <= 5) {
                    h('3c0e');
                    const l = g.ebx = u32(F.rnd(0xe8, 0x64));
                    const b = g.edi = g.ebp = vb(m, p);
                    let y = i8(F.v(0xe8, b, 0x28, 0));
                    m.w32(L(0xb4), y);
                    y += i8(F.v(0xe4, b, 0x170));
                    m.w32(L(0xb4), y);
                    y += i8(F.v(0xe4, b, 0x168));
                    down = y < i32(l);
                  }
                  if (down) { h('3c74'); turn(-1); }
                }
                g.edi = grp;
              });
              g.ebx = u32(gi);
            }
          }
          g.edi = club;
        }
        gi++;
        g.ebx = u32(gi);
        m.w32(L(0xcc), gi);
        if (!(i16(gi) < groups())) break;
      }
    };
    for (let i = 0; ;) {
      one(i);
      i++;
      m.w32(L(0xac), i);
      i = i16(i);
      if (!(i < total)) break;
    }
    return u32(total);
  });

  const api = { PORTS: P, SPEC, HIT };
  if (node) module.exports = api;
  else root.CMGameDayMor = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
