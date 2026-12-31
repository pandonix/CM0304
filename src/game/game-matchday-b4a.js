// W1-Z7: block b4a of the match-day set-up (tools/game-oracle/w1z5-blocks.tsv),
// root 007691d0, ported from cm0304.exe 4.1.5. Same conventions as
// game-matchday.js: a port is fn(R, ecx, ...stack arguments), `E` is its
// entry esp (R.sp when called: the return-address slot), callees are
// entered at the original's esp for the call (`at` / `vat`).
//
// On save 2007-205 the root runs 3 times in the D2 step 0043cb6e/0061c970#1
// (src/test/game-matchday-b4a.test.js). Branches the traced calls do not
// take are either ported from the disassembly (marked "untested") or throw
// Unported with the address (docs/game-heap.md 51 lists them).
// Registered through game-load.js's PORTS.
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const B = node ? require('./game-rules-base.js') : root.CMGameRulesBase;
  const Rt = node ? require('./game-rt.js') : root.CMGameRt;
  const { at, vat, withRegs, keepRegs, saveReg } = B;

  const u32 = v => v >>> 0;
  const i16 = v => (v << 16) >> 16;

  const P = {};
  const SPEC = {};
  function def(addr, args, ret, fn, extra) {
    P[addr] = fn;
    SPEC[addr] = Object.assign({ args, ret }, extra || {});
  }

  const NEW = 0x009740c0;
  const SI_SHORT_DATE = 0x00ab53bc;
  const GAME_DATE = 0x00d54f98;

  // 00975770 (SI_SHORT_DATE; other): this minus other in days, counted as
  // 365 per year (u16 at +6) plus the difference of the days of the year
  // (i16 at +4). The original has two branches (this before other or not)
  // that give the same 32-bit value.
  def(0x00975770, 1, 'u32', (R, t, o) => {
    const m = R.m;
    const ya = m.u16(u32(t + 6)), yb = m.u16(u32(o + 6));
    return u32(Math.imul(ya - yb, 0x16d) + (i16(m.u16(u32(t + 4))) - i16(m.u16(u32(o + 4)))));
  });
  // 004c48c0 (thiscall; out): out = an SI_SHORT_DATE of this's u16 +0x48
  // (day) and +0x4a (year); eax = out
  def(0x004c48c0, 1, 'u32', (R, t, out) => {
    const m = R.m;
    m.w32(out, SI_SHORT_DATE);
    m.w16(u32(out + 4), m.u16(u32(t + 0x48)));
    m.w16(u32(out + 6), m.u16(u32(t + 0x4a)));
    return u32(out);
  });
  // 00797330 (thiscall; i): item i (a signed byte, below the count byte
  // +0xc) of the list at this + 4, by a tail jump to its vf +0x24; else 0
  def(0x00797330, 1, 'u32', (R, t, i) => {
    const b = (i << 24) >> 24;
    if (b < 0 || b >= ((R.m.u8(u32(t + 0xc)) << 24) >> 24)) return 0;
    return R.vcall(u32(t + 4), 0x24, i);
  });
  // 00796f10 (thiscall): [this], made on first use (new 0x2c, 00785460;
  // untested: the traced calls find it made)
  def(0x00796f10, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    const done = dateFrame(R, 0x00a77a8b);
    m.w32(u32(E - 0x10), t);
    saveReg(R, u32(E - 0x14), 'esi');
    if (m.u32(t) !== 0) { done(); return m.u32(t); }
    m.w32(u32(E - 0x1c), 0x00796f35);
    const p = u32(at(R, u32(E - 0x1c), NEW, null, 0x2c));
    m.w32(u32(E - 0x10), p); m.w32(u32(E - 4), 0);
    if (p !== 0) m.w32(u32(E - 0x18), 0x00796f4f);
    const o = p !== 0 ? u32(at(R, u32(E - 0x18), 0x00785460, p)) : 0;
    m.w32(t, o);
    done();
    return o;
  });
  // 00769100 (thiscall): the object at +0x2c (made on first use: new 0x1c,
  // 00797860; untested), then its 00796f10; 0 when there is none
  def(0x00769100, 0, 'u32', (R, t) => {
    const m = R.m;
    const E = R.sp;
    const done = dateFrame(R, 0x00a76a5b);
    m.w32(u32(E - 0x10), t);
    saveReg(R, u32(E - 0x14), 'esi');
    if (m.u32(u32(t + 0x2c)) === 0) {
      m.w32(u32(E - 0x1c), 0x00769127);
      const p = u32(at(R, u32(E - 0x1c), NEW, null, 0x1c));
      m.w32(u32(E - 0x10), p); m.w32(u32(E - 4), 0);
      if (p !== 0) m.w32(u32(E - 0x18), 0x00769141);
      const o = p !== 0 ? u32(at(R, u32(E - 0x18), 0x00797860, p)) : 0;
      m.w32(u32(E - 4), 0xffffffff);
      m.w32(u32(t + 0x2c), o);
    }
    const o = m.u32(u32(t + 0x2c));
    if (o !== 0) m.w32(u32(E - 0x14), 0x0076915d);
    const r = o === 0 ? 0 : at(R, u32(E - 0x14), 0x00796f10, o);
    done();
    return r;
  });
  // 007723d0 / 007724a0 (thiscall; date): with date 0 the u16 at +0x4e /
  // +0x4c (only ax is set; the callers read ax). Otherwise the days between
  // the date and the one 007722a0 / 007722e0 (game-day-slt.js) gives, made at
  // E-0x1c or E-0x14: 975770 for a date after it, else 975ee0.
  const TEB = 0x0efe0000;
  function dateFrame(R, handler) {
    const m = R.m, E = R.sp;
    m.w32(u32(E - 4), 0xffffffff);
    m.w32(u32(E - 8), handler);
    if (!m.segments.some(g => g.base === TEB)) return () => {};
    m.w32(u32(E - 0xc), m.u32(TEB));
    m.w32(TEB, u32(E - 0xc));
    return () => m.w32(TEB, m.u32(u32(E - 0xc)));
  }
  def(0x007723d0, 1, 'u16', (R, t, d) => {
    const m = R.m, E = R.sp;
    if (u32(d) === 0) return m.u16(u32(t + 0x4e));
    const done = dateFrame(R, 0x00a76f90);
    saveReg(R, u32(E - 0x20), 'esi');
    saveReg(R, u32(E - 0x24), 'edi');
    const c = (sp, addr, ecx, a) => withRegs(R, Object.assign({}, R.regs, { esi: u32(d), edi: u32(t) }), () => at(R, u32(sp), addr, ecx, a));
    const end = u32(c(E - 0x2c, 0x007722a0, t, u32(E - 0x1c)));
    const y = m.u16(u32(d + 6)), y2 = m.u16(u32(end + 6));
    const later = y > y2 || (y === y2 && i16(m.u16(u32(d + 4))) > i16(m.u16(u32(end + 4))));
    const o = u32(c(E - 0x2c, 0x007722a0, t, u32(E - (later ? 0x1c : 0x14))));
    m.w32(u32(E - 4), later ? 0 : 1);
    const n = later ? c(E - 0x2c, 0x00975770, d, o) : c(E - 0x2c, 0x00975ee0, o, u32(d));
    done();
    return n;
  });
  def(0x007724a0, 1, 'u16', (R, t, d) => {
    const m = R.m, E = R.sp;
    if (u32(d) === 0) return m.u16(u32(t + 0x4c));
    const done = dateFrame(R, 0x00a76fa8);
    saveReg(R, u32(E - 0x18), 'esi');
    const c = (addr, ecx, a) => withRegs(R, Object.assign({}, R.regs, { esi: u32(d) }), () => at(R, u32(E - 0x20), addr, ecx, a));
    const end = u32(c(0x007722e0, t, u32(E - 0x14)));
    m.w32(u32(E - 4), 0);
    const n = c(0x00975ee0, end, u32(d));
    done();
    return n;
  });

  // 00609ae0 (thiscall; flags): first the six function-static dates at
  // 00d51758, 00d51750, 00d51748, 00d51740, 00d51738, 00d51730 (guard bits
  // 1 .. 0x20 of 00d51760; each made as year 1900, day 0, its destructor
  // registered with atexit). Then the days from the date of 00769100's
  // object (007ce5c0) to the game date (00975770; 300 when there is no
  // object). With flag bit 0 set and 0 days it returns (eax 0).
  // The 3 traced calls on 2007-205 all return at that first test. The rest
  // of the function (W2-MD1, `rest` below) is reached on save 222's day.
  const STATICS = [[1, 0x00d51758], [2, 0x00d51750], [4, 0x00d51748], [8, 0x00d51740],
    [0x10, 0x00d51738], [0x20, 0x00d51730]];
  def(0x00609ae0, 1, 'u32', keepRegs((R, t, flags) => {
    const m = R.m;
    const E = R.sp;
    const sp = u32(E - 0x5c);
    const done = dateFrame(R, 0x00a671a6);
    ['ebx', 'ebp', 'esi', 'edi'].forEach((r, j) => saveReg(R, u32(E - 0x4c - 4 * j), r));
    for (const [bit, obj] of STATICS) {
      if ((m.u8(0x00d51760) & bit) !== 0) continue;
      m.w32(0x00d51760, m.u32(0x00d51760) | bit);
      m.w32(obj, SI_SHORT_DATE);
      m.w16(u32(obj + 6), 0x76c);
      m.w16(u32(obj + 4), 0);
      m.u32(0x00f94ea8);                    // 00a40140 atexit: the stand-in of game-util.js
    }
    for (const k of [0x2c, 0x34, 0x38]) m.w32(u32(E - 0x58 + k), 0);
    m.w8(u32(E - 0x47), 0); m.w8(u32(E - 0x45), 0); m.w32(u32(E - 0x30), 0x2710);
    const g = R.regs = Object.assign({}, R.regs, { ebx: 0x76c, ebp: u32(t), esi: 0, edi: 0 });
    const o = u32(at(R, sp, 0x00769100, t));
    let days = 0x12c;
    if (o !== 0) {
      const d = u32(at(R, sp, 0x007ce5c0, o));
      days = u32(at(R, u32(E - 0x60), 0x00975770, GAME_DATE, d));
    }
    g.ebx = u32(days);
    const r = (flags & 1) !== 0 && days === 0 ? 0 : rest(R, t, flags, E, o, days | 0, g);
    done();
    return r;
  }));

  // ---------------------------------------------------------------------
  // W2-MD1 (docs/game-day.md 3): 00609ae0 past its first test (0x00609cd1),
  // ported from the disassembly; reached for every player in save 222's
  // day steps 0061cc52/0061c970 #4 and #16. The player's condition: the
  // i16 +8 (fitness, 0076aa30), +0xa (0076aa60) and +0xc (0076a460 and the
  // banded clamp), from the days since the date of 00769100's object, the
  // player's injuries (00769020 / 007690e0: the worst byte +0x36), the
  // contract (vf +0x90) and its run-in dates (the six statics; 006096f0,
  // 007a7360 / 007a73c0, 007d71c0), and up to 4 rest entries in the static
  // table 00d516e0 (8 bytes each: a kind byte whose other 3 bytes are the
  // dead stack at E-0x1b .. E-0x19, and a day count). Body esp E-0x58: the
  // locals are kept where the original has them when a callee reads them
  // or they reach .data. Two doubles (D1, D2) are on the x87 stack of the
  // rest loop; the control word is the game's (53-bit), so JS doubles give
  // the same products.
  // ---------------------------------------------------------------------
  const i8 = v => (v << 24) >> 24;
  const vbaseOf = (m, p) => u32(p + 4 + (m.u32(u32(m.u32(u32(p + 4)) + 4)) | 0));
  const TABLE = 0x00d516e0;
  // the switch on the byte b (0060a8xx): the floor of +0xc by b's distance
  // from the middle of 12 .. 43 (FLOORS[band])
  const band = b => {
    const i = b - 0xc;
    if (i < 0 || i > 0x1f) return 5;
    const d = i < 16 ? i : 31 - i;                  // 0 .. 15 from either end
    return d < 6 ? 0 : d === 6 ? 1 : d < 9 ? 2 : d === 9 ? 3 : d === 10 ? 4 : 5;
  };
  const FLOORS = [0, -0xfa, -0x1f4, -0x2ee, -0x384, -0x41a];
  // g: the registers (R.regs), set where the original changes them before a call
  function rest(R, t, flags, E, o, days, g) {
    const m = R.m;
    const Bq = u32(E - 0x58);
    const L = k => u32(Bq + k);
    const ftol = (ra, x) => B.ftolAt(R, Bq, ra, x);
    const C0 = u32(Bq - 4), C1 = u32(Bq - 8), C2 = u32(Bq - 0xc);
    const VB = (sp, slot, ...a) => vat(R, sp, vbaseOf(m, t), slot, ...a);
    const v11c = () => i8(vat(R, C0, t, 0x11c));
    const GD = () => m.u16(0x00d54f9c), GY = () => m.u16(0x00d54f9e);
    m.w32(L(0x2c), 0); m.w32(L(0x34), 0); m.w8(L(0x11), 0); m.w32(L(0x28), 0x2710);
    m.w8(L(0x13), 0); m.w32(L(0x38), 0); m.w32(L(0x24), o); m.w32(L(0x14), days);
    // the cap: 7500 + 200 vf +0x11c, within 8500 .. 9500
    let cap = i16((Math.imul(v11c(), 200) + 0x1d4c) & 0xffff);
    if (cap < 0x2134) cap = 0x2134;
    else if (cap > 0x251c) cap = 0x251c;
    m.w32(L(0x18), cap);
    m.w8(L(0x12), VB(C1, 0x28, 0) & 0xff);
    m.w8(L(0x1c), 0);
    let best = 0;
    if (i8(at(R, C0, 0x00769020, t)) > 0) {
      do {
        const e = u32(at(R, C1, 0x007690e0, t, m.u32(L(0x1c))));
        if (e !== 0) {
          const c = m.u32(u32(e + 4));
          if (i8(m.u8(u32(c + 0x36))) > i8(m.u8(L(0x13)))) { best = g.edi = e; m.w8(L(0x13), m.u8(u32(c + 0x36))); }
        }
        m.w8(L(0x1c), m.u8(L(0x1c)) + 1);
      } while (i8(m.u8(L(0x1c))) < i8(at(R, C0, 0x00769020, t)));
      m.w32(L(0x38), best);
    }
    let c = g.esi = u32(VB(C0, 0x90));
    if (c !== 0) {
      m.w32(L(0x30), u32(at(R, C0, 0x0074d2e0, c)));
      const q = m.u32(u32(c + 0x1c));
      if (q !== 0) c = i8(m.u8(u32(q + 0x60))) > 0 ? u32(vat(R, C1, u32(q + 0x58), 0x24, 0)) : 0;
    } else m.w32(L(0x30), 0);                                                                // untested
    g.esi = c;
    const stamp = () => {
      const oo = m.u32(L(0x24));
      if (oo === 0) throw new Error('00609ae0: no date object (the original writes to address 4)');
      m.w16(u32(oo + 6), GY());
      m.w16(u32(oo + 4), GD());
      return oo;
    };
    // a rest entry (kind, n) at the table's next index (count byte L+0x11)
    const entry = (kind, n) => {
      const k = i8(m.u8(L(0x11)));
      m.w8(L(0x3c), kind);
      m.w32(u32(TABLE + 8 * k), m.u32(L(0x3c)));
      m.w32(u32(TABLE + 8 * k + 4), n);
      m.w8(L(0x11), k + 1);
    };
    if (best === 0) {
      const r30 = c !== 0 ? m.u32(u32(c + 0x30)) : 0;
      if (c !== 0 && !(r30 !== 0 && (vat(R, C1, r30, 0x1c, 1) & 0xff) !== 0)) {
        // 00609df8: no injury, a contract: set the condition outright
        const p74 = () => u32(at(R, C0, 0x0074d2e0, c));
        let note;
        if ((withRegs(R, { ebx: u32(days), ebp: u32(t), esi: c, edi: 0 }, () => at(R, C0, 0x006096f0, t)) & 0xff) !== 0) {
          const v = p74() !== 0 && m.u8(u32(p74() + 0xa3)) === 1 ? 0x2710 : 0x9c4;
          m.w16(u32(t + 0xc), 0);
          at(R, C1, 0x0076aa30, t, 0x2710);
          at(R, C1, 0x0076aa60, t, v);
          note = 5;
        } else {
          const ab = () => { const s = i8(VB(C0, 0x174)); return s + v11c(); };
          if (p74() !== 0 && m.u8(u32(p74() + 0xa3)) === 1) {
            m.w16(u32(t + 0xc), 0);
            at(R, C1, 0x0076aa30, t, u32(Math.imul(ab() + 0x15e, 0x19)));
            at(R, C1, 0x0076aa60, t, u32(Math.imul(ab() + 0x73, 0x32)));
          } else {
            m.w16(u32(t + 0xc), 0);
            at(R, C1, 0x0076aa30, t, u32(Math.imul(ab() + 0x96, 0x32)));
            at(R, C1, 0x0076aa60, t, u32(Math.imul(ab() + 0x5f, 0x32)));
          }
          note = 0x14;
        }
        if (u32(at(R, C0, 0x00769100, t)) !== 0) {
          m.w32(C0, note);
          at(R, C1, 0x007852f0, u32(at(R, C1, 0x00769100, t)), note);
        }
        return stamp();
      }
      // 0060a257
      if (m.u32(u32(t + 0x2c)) === 0) {                                                       // untested
        const p = u32(at(R, C1, 0x009740c0, null, 0x1c));
        m.w32(u32(E - 4), 1);
        const q = p !== 0 ? u32(at(R, C0, 0x00797860, p)) : 0;
        m.w32(u32(E - 4), 0xffffffff);
        m.w32(u32(t + 0x2c), q);
        if (q === 0) return 0;
      }
      if (m.u32(L(0x24)) === 0) {                                                             // untested
        const p = u32(at(R, C1, 0x009740c0, null, 0x2c));
        m.w32(u32(E - 4), 2);
        const q = p !== 0 ? u32(at(R, C0, 0x00785460, p)) : 0;
        m.w32(u32(E - 4), 0xffffffff);
        m.w32(L(0x24), q);
        if (q === 0) return 0;
        m.w32(m.u32(u32(t + 0x2c)), q);
      }
      const d0 = u32(at(R, C0, 0x007ce5c0, m.u32(L(0x24))));
      days = at(R, C1, 0x00975770, GAME_DATE, d0) | 0;
      if (days > 0xd2) days = 0xd2;
      m.w32(L(0x1c), 0);
      if (days < 0) days = 0x12c;                                                             // untested
      g.ebx = u32(days);
      m.w32(L(0x14), days);
      m.w8(u32(E + 4), 0);
      let fl = 0;
      if (u32(VB(C0, 0x84)) !== 0 && (at(R, C0, 0x0078c690, u32(VB(C0, 0x84))) & 0xff) !== 0 &&
        (at(R, C1, 0x00435020, GAME_DATE, 0x00d54fa4) & 0xff) !== 0) fl = 1;                  // untested
      const owner = m.u32(L(0x30));
      if (c === 0 || fl !== 0 || owner === 0) {
        if (days !== 0) entry(2, days);
      } else {
        g.edi = owner;
        if (owner !== m.u32(0x00d516dc) || (at(R, C1, 0x004726f0, GAME_DATE, 0x00d51758) & 0xff) !== 0) {
          let r = u32(at(R, C1, 0x007a7360, owner, L(0x44)));
          m.w16(0x00d51756, m.u16(u32(r + 6)));
          m.w16(0x00d51754, m.u16(u32(r + 4)));
          r = u32(at(R, C1, 0x007a73c0, owner, L(0x44)));
          const ry = m.u16(u32(r + 6));
          m.w16(0x00d51746, ry);
          m.w16(0x00d51744, m.u16(u32(r + 4)));
          m.w16(0x00d51746, ry - 1);
          const c88 = () => m.u32(u32(c + 0x88));
          if (GY() >= 0x7d3 && (at(R, C1, 0x00607e40, GAME_DATE, 0x00d51750) & 0xff) !== 0 && c88() !== 0 &&
            (vat(R, C1, c88(), 0x1c, 1) & 0xff) !== 0) {
            vat(R, C2, c88(), 0xe8, 0x00d51748, 0xffffffff);
            if ((at(R, C1, 0x00461390, 0x00d51748, 0x00d51750) & 0xff) !== 0) {
              const g = u32(at(R, C1, 0x009824d0, null, m.u8(0x00d0d30c)));
              const fx = u32(at(R, C0, 0x007ce5c0, m.u32(u32(g + 8))));
              const f = u32(withRegs(R, { ebx: u32(days), ebp: u32(t), esi: c, edi: owner }, () => at(R, u32(Bq - 0x1c), 0x007d71c0, fx, 0x00d51748, 0x00d51750, c, 0, c88(), 0)));
              let si, di;
              if (f !== 0) { si = m.u16(u32(f + 0x2a)); di = m.u16(u32(f + 0x28)); } else {
                const q = u32(at(R, C1, 0x009761a0, 0x00d51748, 0x1c));
                si = m.u16(u32(q + 6)); di = m.u16(u32(q + 4));
              }
              m.w16(0x00d5174e, si);
              m.w16(0x00d5174c, di);
              if ((at(R, C1, 0x00461390, 0x00d51748, 0x00d51750) & 0xff) !== 0) {
                m.w16(0x00d51756, si);
                m.w16(0x00d51754, di);
              }
            }
          }
          const gd = i16(GD());
          m.w8(0x00d516d9, gd > i16(m.u16(0x00d51744)) && gd < i16(m.u16(0x00d51754)) ? 1 : 0);
          m.w16(0x00d5175e, GY());
          m.w16(0x00d5175c, GD());
        }
        if (m.u8(0x00d516d9) === 0) {
          if (days !== 0) entry(2, days);
        } else {
          // the run-in: the days since the contract's last date, half the
          // run-in, a week and a further date
          const s0 = at(R, C1, 0x00975770, GAME_DATE, 0x00d51740) | 0;
          g.esi = u32(s0);
          if (days > s0) m.w32(L(0x2c), days - s0);
          const T = L(0x44);
          m.w32(T, SI_SHORT_DATE);
          m.w16(u32(T + 4), GD());
          m.w16(u32(T + 6), GY());
          m.w32(u32(E - 4), 3);
          const sum = (at(R, C1, 0x00975770, 0x00d51750, T) | 0) + s0;
          m.w32(u32(E + 4), sum);
          const half = sum * 0.5;
          m.w32(u32(E - 4), 0xffffffff);
          let r = u32(at(R, C1, 0x009761a0, 0x00d51740, ftol(0x0060a5b0, half)));
          m.w16(0x00d5173e, m.u16(u32(r + 6)));
          m.w16(0x00d5173c, m.u16(u32(r + 4)));
          let e7 = at(R, C1, 0x00975770, GAME_DATE, 0x00d51738) | 0;
          if (e7 >= days) e7 = days;
          g.edi = u32(e7);
          r = u32(at(R, C1, 0x009761a0, 0x00d51738, 7));
          m.w16(0x00d51736, m.u16(u32(r + 6)));
          m.w16(0x00d51734, m.u16(u32(r + 4)));
          let e3 = at(R, C1, 0x00975770, GAME_DATE, 0x00d51730) | 0;
          if (e3 >= days) e3 = days;
          let ss = s0, x1c = 0, x34 = 0;
          if (e7 < 0) {                                                                       // untested
            if (ss >= days) ss = days;
          } else {
            if (e3 > 0) {
              const cx = days - m.i32(L(0x2c)) - e3;
              x34 = e3;
              x1c = cx < days ? cx : days;
              if (x1c >= e7) x1c = e7;
              ss = cx - x1c;
            } else {                                                                          // untested
              x1c = days < e7 ? days : e7;
              ss = days - x1c;
            }
            const h = ftol(0x0060a679, half) | 0;
            if (ss >= h) ss = h;
          }
          if (m.i32(L(0x2c)) !== 0) entry(2, m.u32(L(0x2c)));
          if (ss !== 0) entry(0, u32(ss));
          if (x1c !== 0) entry(1, u32(x1c));
          if (x34 !== 0) entry(2, u32(x34));
        }
      }
    } else {
      // 00609faf: injured (the worst injury `best`)
      if (days > 0xd2) { days = 0xd2; m.w32(L(0x14), days); }
      g.ebx = u32(days);
      const d = u32(at(R, C1, 0x004c48c0, best, L(0x44)));
      m.w32(u32(E - 4), 0);
      const diff = at(R, C1, 0x00975770, GAME_DATE, d) | 0;
      g.esi = u32(diff);
      m.w32(u32(E - 4), 0xffffffff);
      const past = diff > i16(at(R, C1, 0x007724a0, best, 0));
      if (past) {
        // 0060a055: past the days of 007724a0; before or after those of 007723d0
        const n23 = () => i16(at(R, C1, 0x007723d0, best, 0)), n24 = () => i16(at(R, C1, 0x007724a0, best, 0));
        const within = v => (v < 0 ? 0 : v > days ? days : v);
        let hurt, back = 0;                                            // kinds 1 and 2
        if (diff <= n23()) {
          m.w32(L(0x18), cap - i16(Math.imul(n23() - diff, 0x1f4)));
          hurt = days < n24() + diff ? within(diff - n24()) : days;
          const a = Math.min(days - hurt, days);
          if (a > 0) entry(0, u32(a));
        } else if (days > diff - n24()) {
          back = within(days - n23());
          hurt = within(diff - back - n24());
          const a = Math.min(hurt - back + days, days);
          if (a > 0) entry(0, u32(a));
        } else if (diff < n23()) {                                      // untested
          back = within(diff - n23());
          hurt = days - back;
        } else { back = days; hurt = 0; }
        if (hurt !== 0) entry(1, u32(hurt));
        if (back !== 0) entry(2, u32(back));
        m.w32(L(0x28), u32(Math.min(m.i32(L(0x18)), 0x251c)));
      } else if ((flags & 2) !== 0) {                                                                // untested
        m.w8(L(0x3c), 0);
        entry(0, u32(i16(at(R, C1, 0x007723d0, best, GAME_DATE))));
      } else if (days !== 0) entry(0, u32(days));
      if (!past) m.w32(L(0x28), u32(cap - 1000));
    }
    // 0060a74c: before the date 00d54fa4 (a break), the condition +0xc
    // loses ground by the days since it
    const fy = m.u16(0x00d54faa), gy = GY();
    let before = fy < gy;
    if (fy === gy) {
      const fd = i16(m.u16(0x00d54fa8)), gd = i16(GD());
      before = fd < gd || (fd === gd && i8(m.u8(0x00d54fac)) < i8(m.u8(0x00d54fa0)));
    }
    if (before) {
      const s = at(R, C1, 0x00975770, GAME_DATE, 0x00d54fa4) | 0;
      const ms = s < days ? s : days;
      g.esi = u32(s);
      const ax = i16(m.u16(u32(t + 0xc)));
      const b = i8(m.u8(L(0x12)));
      let v;
      if (ax < -0x2ee) v = -ms;                                                               // untested
      else if (ax > 0x44c) v = -Math.imul(ms, ftol(0x0060a7e9, ((ax - 0x44c) * 0.0053 + 1.0) * 14.0)); // untested
      else if (b < 0x17 && b < (at(R, C1, 0x00982790, 0x00eee510, 0x19) | 0)) {
        const [f, ra] = b < 0x11 ? [0.7, 0x0060a841] : b < 0x13 ? [0.75, 0x0060a867] : b < 0x15 ? [0.85, 0x0060a88a] : [0.95, 0x0060a8a9];
        v = ftol(ra, Math.imul(ms, -14) * f);
      } else if (b > 0x22) v = ftol(0x0060a8cf, Math.imul(ms, -14) * 0.95);
      else v = Math.imul(ms, -14);
      at(R, C1, 0x0076a460, t, u32(v));
    }
    let bl = i8(m.u8(L(0x12)));
    if (i8(vat(R, C0, t, 0x84)) >= 0xf && bl >= 0x1e) bl = 0x1e;
    const fl0 = FLOORS[band(bl)];
    const cur = i16(m.u16(u32(t + 0xc)));
    m.w16(u32(t + 0xc), cur > fl0 ? cur : fl0);
    if (i8(vat(R, C0, t, 0x84)) >= 0xf && i16(m.u16(u32(t + 0xc))) >= 0x41a) m.w16(u32(t + 0xc), 0x41a);
    // 0060a9b3: fitness from the rest entries
    days = m.i32(L(0x14));
    const oo = m.u32(L(0x24));
    g.ebx = u32(days); g.edi = oo;
    at(R, C1, 0x00785300, oo, u32(days));
    let esi = i16(m.u16(u32(t + 0xa)));
    g.esi = u32(esi);
    m.w32(L(0x34), esi);
    let e5c = esi;
    const dd = at(R, C1, 0x00975770, GAME_DATE, u32(at(R, C0, 0x00785270, oo))) | 0;
    if (dd > 0) {
      const ed = dd < days ? dd : days;
      if (ed > 0) {
        const a = i8(VB(C0, 0x174));
        let bx = 100 - ((a / 2) | 0);
        bx -= v11c();
        esi -= Math.imul(bx, ed);
        e5c = esi;
        if (esi < Math.imul(v11c() + 0x32, 100)) { esi = Math.imul(v11c() + 0x32, 100); e5c = esi; }
        else if (esi > 0x2710) { esi = 0x2710; e5c = esi; }
      }
    }
    m.w32(u32(E + 4), e5c);
    const sum = esi + m.i32(L(0x34));
    let D1 = sum * 5e-05;
    if (D1 < 0.75) D1 = 0.75;
    else if (D1 > 1.0) D1 = 1.0;                                                              // untested
    const c0 = i16(m.u16(u32(t + 0xc)));
    let D2 = 1.0;
    if (c0 > 0x2ee) {                                                                         // untested
      D2 = 1.0 - (c0 - 0x2ee) * 0.001;
      if (D2 < 0.725) D2 = 0.725;
      else if (D2 > 1.0) D2 = 1.0;
    }
    esi = i16(m.u16(u32(t + 8)));
    const b8 = vat(R, C0, t, 0x11c) & 0xff;
    let r = (at(R, C0, 0x00785290, oo) - b8) & 0xff;
    if ((r & 0x80) !== 0) r = 0;
    else if (r > 0x64) r = 0x64;
    const t1 = ftol(0x0060ab62, i16((0x591 - r * 12) & 0xffff) * D2 * D1);
    const t2 = ftol(0x0060ab79, D2 * D1 * 300.0);
    m.w32(L(0x2c), t1);
    m.w32(L(0x14), t2);
    const w3c = (0x96 - v11c() - i8(VB(C0, 0x174))) & 0xffff;
    m.w16(L(0x3c), w3c);
    const floor = Math.imul(((Math.imul(v11c(), 0x19) / 20) | 0) + 0xf, 100);
    const n = i8(m.u8(L(0x11)));
    const k2 = (x, K, ra) => ftol(ra, x * D2 * D1 * K) | 0;
    for (let j = 0; j < n; j++) {
      const kind = i8(m.u8(u32(TABLE + 8 * j)));
      const val = m.i32(u32(TABLE + 8 * j + 4));
      const prev = esi;
      if (kind === 0) esi -= Math.imul(i16(w3c), val);
      else if (kind === 1) {
        esi += Math.imul(i16(t2 & 0xffff), val);
        if (esi < floor) esi = floor;
        else if (esi > m.i32(L(0x18))) esi = m.i32(L(0x18));                                  // 0060ad27: as the injury left it
        continue;
      } else if (kind === 2) {
        esi = prev + Math.imul(i16(t1 & 0xffff), val);
        if (prev > 0x267a) esi = prev - k2(esi - prev, -0.1, 0x0060ac48);                                // untested
        else if (prev > 0x2328) {                                                             // untested
          esi = prev - k2(esi - prev, -0.2, 0x0060ac72);
          if (esi > 0x267a) esi = 0x267a - k2(esi - 0x267a, -0.5, 0x0060ad0c);
        } else if (prev > 0x1b58) {
          esi = prev - k2(esi - prev, -0.925, 0x0060acb7);
          if (esi > 0x2328) esi = 0x2328 - k2(esi - 0x2328, -0.2, 0x0060ace0);
          if (esi > 0x267a) esi = 0x267a - k2(esi - 0x267a, -0.5, 0x0060ad0c);
        }
      } else continue;                                                                        // untested
      if (esi < floor) esi = floor;
      else if (esi > 0x2710) esi = 0x2710;
    }
    let edi = e5c;
    if (m.u32(L(0x38)) !== 0) {
      if (edi > 0x2328) edi = 0x2328;
      if (esi > 0x251c) esi = 0x251c;
    }
    if (esi < floor) esi = floor;
    else if (esi > i16(m.u16(L(0x28)))) esi = i16(m.u16(L(0x28)));
    if (edi < 0x7d0) edi = 0x7d0;
    else if (edi > 0x2710) edi = 0x2710;
    g.esi = u32(esi); g.edi = u32(edi);
    at(R, C1, 0x0076aa30, t, u32(esi));
    at(R, C1, 0x0076aa60, t, u32(edi));
    stamp();
    return GD();
  }

  // 007691d0 (thiscall): 00609ae0 with flag 1; then item 0 of the list at
  // +0x2c (00797330; 0 when there is no list or no item: al 0). With an
  // item: the days from its date (004c48c0) to the game date (00975770).
  // al 2 when (the item's byte +0x50 is not 2, or its 007723d0 is over 5)
  // and the days are below its 007724a0; else al 1 (after one more
  // 007723d0 call on the first path). Only al is set.
  def(0x007691d0, 0, 'u8', (R, t) => {
    const m = R.m;
    const E = R.sp;
    const sp = u32(E - 0x20);
    at(R, sp, 0x00609ae0, t, 1);
    const l = m.u32(u32(t + 0x2c));
    if (l === 0) return 0;
    const e = u32(at(R, sp, 0x00797330, l, 0));
    if (e === 0) return 0;
    const d = u32(at(R, u32(E - 0x24), 0x004c48c0, e, u32(E - 0x14)));
    const days = u32(at(R, u32(E - 0x24), 0x00975770, GAME_DATE, d)) | 0;
    if (m.u8(u32(e + 0x50)) === 2) {
      if (i16(at(R, u32(E - 0x24), 0x007723d0, e, 0)) <= 5) return 1;
    }
    if (days < i16(at(R, u32(E - 0x24), 0x007724a0, e, 0))) return 2;
    at(R, u32(E - 0x24), 0x007723d0, e, 0);
    return 1;
  });

  const api = { PORTS: P, SPEC };
  if (node && module.exports) module.exports = api;
  else root.CMGameMatchdayB4a = api;
})(this);
