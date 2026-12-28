// W2-CR: the rule groups' daily work (docs/game-day.md, W2-CR section),
// ported from cm0304.exe 4.1.5 by its disassembly. RULE_GROUP_MANAGER's
// slot-4 handler 007afe50 (game-day-h1.js) calls, for the time message:
//
//   007d1f00  on +8 (the rules' object): at 12:00 five sub-managers'
//             noon work (+0x5dc .. +0x5f4), then always 007f7a90 on
//             +0x5f0 and 007d8d60 on this, and 007d0b80 when the year
//             changed (word 00d54f9e against +0x33d4)
//   007a8f30  on each rule group: the rules' per-period pass (two passes of
//             vf +0xd8), the midnight work (the list +0x30, the season
//             change on the group's start day), 15:00 date checks, 12:00
//             vf 8 on +0x28's +0x50, and the start day's counter (+0x3c)
//
// The game date is the static at 00d54f9c (day word, year word 00d54f9e,
// period byte 00d54fa0); a period p > 0 is the time HHMM
// ((p-1)/4+6)*100 + ((p-1)%4)*15 (the inline form of 00434fe0), compared
// as a 16-bit word.
//
// Conventions as in game-day-h1.js: a port is fn(R, ecx, ...stack
// arguments); E is its entry esp (R.sp when called: the return-address
// slot); callees are entered at the original's esp for the call (`at` /
// `vat` of game-rules-base.js); callee-saved registers are set in the
// register shadow as the original holds them; byte loop counters the
// original keeps in its frame and pushes as dwords are kept in memory and
// read back as dwords. Branches save 222's day does not take are ported
// from the disassembly and marked "untested". Registered through
// game-load.js's PORTS.
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const B = node ? require('./game-rules-base.js') : root.CMGameRulesBase;
  const { at, vat, pat, withRegs, saveReg } = B;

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

  const TODAY = 0x00d54f9c;             // day word; year word +2; period byte +4
  const DAY = TODAY, YEAR = TODAY + 2, PERIOD = TODAY + 4;
  // the period byte as HHMM (low 16 bits, as the original compares ax);
  // period 0 is 0
  // (hhmm32: the whole eax the inline code leaves)
  function hhmm32(p) {
    p = i8(p);
    const q = p - 1;
    return u32((Math.trunc(q / 4) + 6) * 100 + (q % 4) * 15);
  }
  const hhmm = p => (i8(p) === 0 ? 0 : hhmm32(p) & 0xffff);
  const regKey = (R, sp, key, regs) => u32(withRegs(R, regs || {}, () => at(R, sp, 0x009824d0, null, R.m.u8(key))));

  // 007d1f00 (thiscall on the rules' object, RULE_GROUP_MANAGER+8): esi
  // saved at E-4. At 12:00: 007ee990 on +0x5dc, 008b3760 on +0x5e0,
  // 007dd6d0 on +0x5e8, 0080e980 on +0x5ec, 007fc470 on +0x5f4. Then
  // 007f7a90 on +0x5f0 and 007d8d60 on this; when the year word 00d54f9e
  // is not +0x33d4: 007d0b80(year). eax is the zero-extended year when it
  // is the same, else 007d0b80's.
  def(0x007d1f00, 0, 'u32', (R, s) => {
    const m = R.m, E = R.sp;
    saveReg(R, u32(E - 4), 'esi');
    const rg = { esi: u32(s) };
    const C = (addr, ecx) => withRegs(R, rg, () => at(R, u32(E - 8), addr, ecx));
    if (hhmm(m.u8(PERIOD)) === 0x4b0) {
      C(0x007ee990, m.u32(u32(s + 0x5dc)));
      C(0x008b3760, m.u32(u32(s + 0x5e0)));
      C(0x007dd6d0, m.u32(u32(s + 0x5e8)));
      C(0x0080e980, m.u32(u32(s + 0x5ec)));
      C(0x007fc470, m.u32(u32(s + 0x5f4)));
    }
    C(0x007f7a90, m.u32(u32(s + 0x5f0)));
    C(0x007d8d60, u32(s));
    const y = m.u16(YEAR);
    if (y === m.u16(u32(s + 0x33d4))) return y;
    return u32(withRegs(R, rg, () => at(R, u32(E - 0xc), 0x007d0b80, u32(s), y)));   // untested: the year changes
  });

  // 007a8f30 (thiscall on a RULE_GROUP; no arguments): see the file head.
  // Frame (E = entry esp): SEH at E-0xc .. E-4 (handler 00a78b06; E-4 is
  // the state), the start-day word at E-0x38, the pass byte at E-0x41, the
  // rule index byte at E-0x40 (pushed as the dword at E-0x40), the flags
  // buffer at E-0x3c, the five dates of the 15:00 checks at E-0x34,
  // E-0x24, E-0x1c, E-0x14, E-0x2c (vtable 00ab53bc, day +4, year +6);
  // saved ebx, ebp, esi, edi at E-0x48 .. E-0x54. Statics: the registry
  // value of key 00d0d30c in 00d552ec (guard 00d552f0 bit 0).
  // The rules: count byte +8 (signed), vf +0x24(i) on this.
  def(0x007a8f30, 0, 'u32', (R, s) => {
    const m = R.m, E = R.sp;
    s = u32(s);
    const done = seh(R, E, 0x00a78b06);
    try {
      saveReg(R, u32(E - 0x48), 'ebx');
      saveReg(R, u32(E - 0x4c), 'ebp');
      saveReg(R, u32(E - 0x50), 'esi');
      saveReg(R, u32(E - 0x54), 'edi');
      const r0 = R.regs || {};
      let ebx = r0.ebx, ebp = r0.ebp, edi = r0.edi;
      const RG = () => ({ ebx, ebp, esi: s, edi });
      const A = (sp, addr, ecx, ...a) => u32(withRegs(R, RG(), () => at(R, u32(sp), addr, ecx, ...a)));
      const V = (sp, obj, slot, ...a) => u32(withRegs(R, RG(), () => vat(R, u32(sp), obj, slot, ...a)));
      const K = (sp, key) => regKey(R, u32(sp), key, RG());
      const S1 = u32(E - 0x5c);             // the callee's esp for one pushed argument
      const S0 = u32(E - 0x58);
      const nRules = () => i8(m.u8(u32(s + 8)));
      const IDX = u32(E - 0x40);
      const rule = () => V(S1, s, 0x24, m.u32(IDX));
      let eax = 0;

      if ((m.u8(0x00d552f0) & 1) === 0) {
        m.w32(0x00d552f0, m.u32(0x00d552f0) | 1);
        m.w32(u32(E - 4), 0);
        m.w32(0x00d552ec, K(S1, 0x00d0d30c));
        m.w32(u32(E - 4), 0xffffffff);
      }
      const startDay = m.u16(u32(m.u32(u32(s + 0x28)) + 0xa));
      m.w16(u32(E - 0x38), startDay);
      let bl;
      const exit = () => eax;

      if (m.u8(u32(s + 0x14)) !== 0) {
        // the rules' two passes: vf +0xd8(pass == 0) on each rule whose
        // vf +0x1c(1) says so
        m.w8(u32(E - 0x41), 0);
        do {
          const low = v => { bl = v; if (ebx !== undefined && ebx !== null) ebx = u32((ebx & 0xffffff00) | v); };
          low(0);
          m.w8(IDX, 0);
          if (nRules() > 0) {
            do {
              edi = rule();
              eax = V(S1, edi, 0x1c, 1);
              if ((eax & 0xff) !== 0) eax = V(S1, edi, 0xd8, m.u8(u32(E - 0x41)) === 0 ? 1 : 0);
              low((bl + 1) & 0xff);
              m.w8(IDX, bl);
            } while (i8(bl) < nRules());
          }
          const pass = (m.u8(u32(E - 0x41)) + 1) & 0xff;
          m.w8(u32(E - 0x41), pass);
          if (i8(pass) >= 2) break;
        } while (true);

        let toNoon = true;                    // false: on to 0x7a93ca
        if (hhmm(m.u8(PERIOD)) === 0) {
          // midnight: the list +0x30 (count word +0x38)
          edi = 0;
          if (i16(m.u16(u32(s + 0x38))) > 0) {
            ebp = u32(s + 0x30);
            do {
              const rec = V(S1, ebp, 0x1c, edi);
              const o = m.u32(u32(rec + 4));
              let run = false;
              if (m.u8(u32(o + 0x78)) !== 0) {
                V(u32(E - 0x64), ebp, 0x10, edi, 1, 1);   // untested
                edi = u32(edi - 1);
              } else {
                const cx = m.u16(u32(o + 0x94));
                if (m.u16(DAY) === cx && m.u16(YEAR) === u32(i8(m.u8(u32(o + 0x96))) + m.u16(u32(o + 0x7c)))) run = true;
                else if (cx === 0xffff) run = true;
                if (run) {                                    // untested
                  V(S1, m.u32(u32(rec + 4)), 0x13c, m.u8(u32(rec + 8)));
                  V(u32(E - 0x64), ebp, 0x10, edi, 1, 1);
                  edi = u32(edi - 1);
                }
              }
              edi = u32(edi + 1);
            } while (i16(edi) < i16(m.u16(u32(s + 0x38))));
          }
          if (m.u16(DAY) === m.u16(u32(E - 0x38))) {
            // untested: the season change on the group's start day
            edi = K(S1, 0x00d0d318);
            ebx = A(S1, 0x007caf70, null);
            ebp = A(S1, 0x00653fe0, null);
            m.w32(u32(E - 0x2c), K(u32(E - 0x60), 0x00d0d31a));
            m.w32(u32(E - 0x3c), A(S0, 0x007ce650, m.u32(u32(m.u32(0x00d552ec) + 8))));
            m.w32(u32(E - 0x34), K(S1, 0x00d0d309));
            A(S1, 0x006b4250, edi, s);
            A(S1, 0x007ce020, ebx, s);
            A(S1, 0x006554f0, ebp, s);
            A(S1, 0x007fab10, m.u32(u32(E - 0x3c)), s);
            if (m.u32(u32(s + 0xc)) !== 0) {
              const al = A(S0, 0x006e02b0, m.u32(u32(E - 0x34))) & 0xff;
              if (al !== 0 && m.u16(YEAR) > 0x7d3) A(S1, 0x0066be00, m.u32(u32(E - 0x2c)), m.u32(u32(s + 0xc)));
            }
          }
          // 0x7a9173
          const bx = m.u16(DAY);
          ebx = r0.ebx == null ? null : u32((ebx & ~0xffff) | bx);
          if (bx === m.u16(u32(E - 0x38)) || m.u8(u32(m.u32(u32(s + 0x28)) + 0xc)) !== 0) {
            // untested from here to 0x7a93ca: the start day (or the
            // group's pending flag +0x28's +0xc)
            toNoon = false;
            const r = seasonDay(bx);
            if (r === 'exit') return exit();
            if (r === 'end') return startDayEnd();
          }
        }
        void toNoon;
        // 0x7a93ca
        bl = m.u8(PERIOD);
        if (bl !== 0 && hhmm(bl) === 0x5dc) {
          const r = afternoon();
          if (r === 'exit') return exit();
          bl = m.u8(PERIOD);
          m.w32(u32(E - 4), 0xffffffff);
        }
        // 0x7a972c
        const g = m.u32(u32(s + 0x28));
        edi = g;
        eax = m.u32(u32(g + 0x50));
        if (eax !== 0 && bl !== 0) {
          eax = hhmm32(bl);
          if ((eax & 0xffff) === 0x4b0) eax = V(S0, m.u32(u32(g + 0x50)), 8);
        }
      }
      return startDayEnd();

      // 0x7a918f .. 0x7a93ca: 'end' goes to 0x7a976f, 'exit' to 0x7a987d,
      // else on to 0x7a93ca
      function seasonDay(bx) {
        edi = m.u32(u32(s + 0x28));
        const cx = m.u16(u32(s + 0x3c));
        if (cx < m.u16(u32(edi + 8))) return 'end';
        const dx = m.u16(u32(s + 0x44)), ax = m.u16(u32(s + 0x4c));
        const y = m.u16(YEAR);
        if (!(i16(dx) < i16(ax)) && !(i16(ax) < 0x14)) {
          if (m.u8(u32(edi + 0xc)) === 0 && !(cx < y)) return 'end';
        } else if (i16(bx) < 0xb4) {
          if (cx >= y) return 'end';
        } else if (cx > y) return 'end';
        // 0x7a91f0
        if (m.u8(u32(s + 0x2d)) === 9) {
          const al = A(S1, 0x007d5470, m.u32(u32(m.u32(0x00d552ec) + 8)), s) & 0xff;
          if (al === 0) {
            m.w8(u32(m.u32(u32(s + 0x28)) + 0xc), 1);
            return 'end';
          }
        }
        m.w8(u32(m.u32(u32(s + 0x28)) + 0xc), 0);
        const n = i8(m.u8(u32(s + 8)));
        if (n !== 0) {
          ebp = A(S1, 0x009740c0, null, u32(n));
          m.w32(u32(E - 0x3c), ebp);
        } else {
          m.w32(u32(E - 0x3c), 0);
          ebp = 0;
        }
        bl = 0;
        m.w8(IDX, 0);
        if (nRules() > 0) {
          do {
            edi = rule();
            let al = V(S1, edi, 0x1c, 1) & 0xff;
            if (al !== 0) al = V(u32(E - 0x68), edi, 0xe4, 1, 1, 0xffffffff, 1) & 0xff;
            else al = 1;
            m.w8(u32(ebp + i8(bl)), al);
            bl = (bl + 1) & 0xff;
            m.w8(IDX, bl);
          } while (i8(bl) < nRules());
        }
        const fn = A(S1, 0x007a6020, s, 0x00c1ec24);
        if (fn !== 0) pat(R, u32(E - 0x60), fn, m.u32(u32(s + 0x28)), (m.u16(u32(s + 0x3c)) + 1) & 0xffff);
        bl = 0;
        m.w8(IDX, 0);
        if (nRules() > 0) {
          do {
            edi = rule();
            if ((V(S1, edi, 0x1c, 1) & 0xff) !== 0 && m.u8(u32(ebp + i8(bl))) !== 0) A(u32(E - 0x60), 0x007a8490, s, edi, 1);
            bl = (bl + 1) & 0xff;
            m.w8(IDX, bl);
          } while (i8(bl) < nRules());
        }
        if (m.u8(u32(s + 0x2d)) === 9) {
          edi = K(S0 - 4, 0x00d0d313);
          ebx = K(u32(E - 0x60), 0x00d0d314);
          ebp = K(u32(E - 0x64), 0x00d0d312);
          A(S1, 0x005e9560, edi, m.u32(u32(s + 0xc)));
          A(S1, 0x00611ad0, ebx, m.u32(u32(s + 0xc)));
          const c = m.u32(u32(s + 0xc));
          const o = A(S1, 0x005d1740, null, c);
          A(S1, 0x005d1760, o, c);          // its ret 4 takes 005d1740's argument
          A(S1, 0x006cac50, ebp, s);
          ebp = m.u32(u32(E - 0x3c));
        }
        bl = 0;
        m.w8(IDX, 0);
        if (nRules() > 0) {
          do {
            edi = rule();
            if ((V(S1, edi, 0x1c, 1) & 0xff) !== 0 && (V(S0, edi, 0x38) & 0xff) !== 0) V(S0, edi, 0x148);
            bl = (bl + 1) & 0xff;
            m.w8(IDX, bl);
          } while (i8(bl) < nRules());
        }
        if (ebp !== 0) A(S1, 0x009740b0, null, ebp);
        return null;
      }

      // 0x7a9409 .. 0x7a971e (15:00): five dates, then the checks; 'exit'
      // when a registry value it needs is missing
      function afternoon() {
        const D = (a, src) => {
          m.w32(u32(a), 0x00ab53bc);
          m.w16(u32(a + 4), m.u16(u32(src + 4)));
          m.w16(u32(a + 6), m.u16(u32(src + 6)));
        };
        edi = u32(s + 0x40);
        D(E - 0x34, A(S1, 0x009762d0, edi, 0x1e));
        m.w32(u32(E - 4), 1);
        D(E - 0x24, A(S1, 0x009762d0, edi, 5));
        m.w8(u32(E - 4), 2);
        D(E - 0x1c, A(S1, 0x009762d0, u32(s + 0x48), 0x1e));
        m.w8(u32(E - 4), 3);
        D(E - 0x14, A(S1, 0x009762d0, edi, 0xa));
        m.w32(u32(E - 0x2c), 0x00ab53bc);
        m.w16(u32(E - 0x28), m.u16(DAY));
        m.w16(u32(E - 0x26), m.u16(YEAR));
        m.w8(u32(E - 4), 5);
        const bp = m.u16(YEAR), today = m.u16(u32(E - 0x28));
        const on = () => m.u8(u32(s + 0x14)) !== 0, is9 = () => m.u8(u32(s + 0x2d)) === 9, c = () => m.u32(u32(s + 0xc));
        if (bp === m.u16(u32(E - 0x16)) && m.u16(DAY) === m.u16(u32(E - 0x18)) && hhmm(m.u8(PERIOD)) === 0x5dc &&
            is9() && on() && c() !== 0) {                                   // untested
          const o = K(S1, 0x00d0d319);
          if (o === 0) return 'exit';
          A(S1, 0x00631bf0, o, c());
        }
        if (bp === m.u16(u32(s + 0x4e)) && today === m.u16(u32(s + 0x4c)) && is9() && on() && c() !== 0) {  // untested
          let o = K(S1, 0x00d0d319);
          if (o === 0) return 'exit';
          A(S1, 0x00631860, o, c());
          o = K(S1, 0x00d0d30f);
          if (o === 0) return 'exit';
          A(S1, 0x005dad00, o, c());
        }
        if (bp === m.u16(u32(E - 0xe)) && today === m.u16(u32(E - 0x10)) && on() && is9() && c() !== 0) {  // untested
          A(S1, 0x005ddc70, K(S1, 0x00d0d30f), c());
        }
        if (bp === m.u16(u32(E - 0x2e)) && today === m.u16(u32(E - 0x30)) && on() && is9() && c() !== 0) {  // untested
          const o = K(S1, 0x00d0d319);
          if (o === 0) return 'exit';
          A(S1, 0x00631a20, o, c());
        }
        if (bp === m.u16(u32(E - 0x1e)) && today === m.u16(u32(E - 0x20)) && c() !== 0 && on()) {   // untested
          const o = K(S1, 0x00d0d319);
          if (o === 0) return 'exit';
          A(S1, 0x00631680, o, c());
          bl = 0;
          m.w8(u32(E - 0x3c), 0);
          if (nRules() > 0) {
            do {
              const k = m.u32(u32(E - 0x3c));
              const r = V(S1, s, 0x24, k);
              if (r !== 0 && (V(S0, V(S1, s, 0x24, k), 0x30) & 0xff) !== 0 &&
                  m.u8(u32(V(S1, s, 0x24, k) + 0x78)) === 1 &&
                  V(S0, V(S1, s, 0x24, k), 0x114) !== 0 &&
                  (V(S1, V(S1, s, 0x24, k), 0x1c, 1) & 0xff) !== 0) {
                A(S0, 0x007c21a0, V(S0, V(S1, s, 0x24, k), 0x114));
              }
              bl = (bl + 1) & 0xff;
              m.w8(u32(E - 0x3c), bl);
            } while (i8(bl) < nRules());
          }
        }
        return null;
      }

      // 0x7a976f .. 0x7a987d: on the start day at midnight, the day counter
      // +0x3c and what follows it
      function startDayEnd() {
        if (m.u16(DAY) !== m.u16(u32(E - 0x38))) return exit();
        const p = m.u8(PERIOD);
        eax = u32((eax & ~0xff) | p);
        if (p !== 0) {                                               // untested
          eax = hhmm32(p);
          if ((eax & 0xffff) !== 0) return exit();
        }
        // the start day's midnight (first reached by day 231 record 447,
        // W2-SZN1)
        m.w16(u32(s + 0x3c), m.u16(u32(s + 0x3c)) + 1);
        if (m.u8(u32(s + 0x14)) !== 0 && m.u16(u32(s + 0x3c)) >= m.u16(u32(m.u32(u32(s + 0x28)) + 8))) {
          // 008212c0 takes the group pushed for 007ce630 (no argument of
          // its own: entered at the same esp)
          const o = A(S1, 0x007ce630, m.u32(u32(m.u32(0x00d552ec) + 8)), s);
          A(S1, 0x008212c0, o, s);
        }
        const g = m.u32(u32(s + 0x28));
        if (m.u32(u32(g + 0x4c)) !== 0) {
          m.w16(u32(s + 0x56), m.u16(u32(s + 0x4e)));
          m.w16(u32(s + 0x54), m.u16(u32(s + 0x4c)));
          A(S1, 0x00808d50, m.u32(u32(m.u32(u32(s + 0x28)) + 0x4c)), m.u16(u32(s + 0x3c)));
        }
        bl = 0;
        m.w8(IDX, 0);
        if (nRules() > 0) {
          do {
            edi = rule();
            if ((V(S1, edi, 0x1c, 1) & 0xff) !== 0 && (V(S0, edi, 0x30) & 0xff) === 0 &&
                m.u8(u32(edi + 0xd4)) !== 0 && (V(u32(E - 0x68), edi, 0xe4, 1, 1, 0xffffffff, 1) & 0xff) !== 0) {
              A(u32(E - 0x60), 0x007a8490, s, edi, 0);
            }
            bl = (bl + 1) & 0xff;
            m.w8(IDX, bl);
          } while (i8(bl) < nRules());
        }
        // al: the rule count (mov al, [esi+8] at 0x7a9813 / 0x7a9870);
        // the high bytes are not tracked
        eax = u32((eax & ~0xff) | m.u8(u32(s + 8)));
        return exit();
      }
    } finally {
      done();
    }
  });

  // 00a40140 atexit(fn) as game-day-db.js sees it: the oracle's stand-ins
  // keep nothing; only the read of the exe's table pointer is left
  const ATEXIT_TABLE = 0x00f94ea8;
  const atexit = R => (R.m.u32(ATEXIT_TABLE) === 0xffffffff ? 0 : 0xffffffff);

  // 007d8d60 (thiscall on the rules' object): the static date 00d554a0
  // (guard 00d554ac bit 0) made on first use by 00436900(0x4b0, 1, 8,
  // 0x76c, 0) with its destructor 00ab1750 registered (atexit). When the
  // year word is not +0x5ba: 007d6e50(year). When today's day is the
  // static's day (+4) and today's time is its time (period byte +8, both
  // as HHMM, 0 for period 0): 007d70c0. Then 007d7c10 on this (eax).
  // Frame: SEH at E-0xc .. E-4 (handler 00a7b5de), esi at E-0x10, edi at
  // E-0x14.
  const D554 = 0x00d554a0;
  def(0x007d8d60, 0, 'u32', (R, s) => {
    const m = R.m, E = R.sp;
    s = u32(s);
    const done = seh(R, E, 0x00a7b5de);
    try {
      saveReg(R, u32(E - 0x10), 'esi');
      saveReg(R, u32(E - 0x14), 'edi');
      const rg = { edi: s };
      if ((m.u8(0x00d554ac) & 1) === 0) {
        m.w32(0x00d554ac, m.u32(0x00d554ac) | 1);
        m.w32(u32(E - 4), 0);
        withRegs(R, rg, () => at(R, u32(E - 0x2c), 0x00436900, D554, 0x4b0, 1, 8, 0x76c, 0));
        m.w32(u32(E - 0x18), 0x00ab1750);
        atexit(R);
        m.w32(u32(E - 4), 0xffffffff);
      }
      const y = m.u16(YEAR);
      if (y !== m.u16(u32(s + 0x5ba))) withRegs(R, rg, () => at(R, u32(E - 0x1c), 0x007d6e50, s, y));   // untested
      if (m.u16(DAY) === m.u16(u32(D554 + 4)) && hhmm(m.u8(PERIOD)) === hhmm(m.u8(u32(D554 + 8)))) {
        withRegs(R, rg, () => at(R, u32(E - 0x18), 0x007d70c0, null));
      }
      return u32(withRegs(R, rg, () => at(R, u32(E - 0x18), 0x007d7c10, s)));
    } finally {
      done();
    }
  });

  // 007d7c10 (thiscall on the rules' object): the registry value of key
  // 00d0d30e kept in 00d55498 on first use (guard 00d5549c bit 0). The
  // list at +0x5c4 (head +4, cursor +0xc): each node's item (+0) whose
  // date words +0x44/+0x46 differ from +0x58/+0x5a gets 0064fd50 on
  // 00d55498 twice, (item, +0x20, 0) and (item, +0x24, 0). Then 007d7530
  // empties the list (eax).
  // Frame: SEH at E-0xc .. E-4 (handler 00a7b50e), esi at E-0x10, edi at
  // E-0x14.
  def(0x007d7c10, 0, 'u32', (R, s) => {
    const m = R.m, E = R.sp;
    s = u32(s);
    const done = seh(R, E, 0x00a7b50e);
    try {
      saveReg(R, u32(E - 0x10), 'esi');
      saveReg(R, u32(E - 0x14), 'edi');
      if ((m.u8(0x00d5549c) & 1) === 0) {
        m.w32(0x00d5549c, m.u32(0x00d5549c) | 1);
        m.w32(u32(E - 4), 0);
        m.w32(0x00d55498, regKey(R, u32(E - 0x1c), 0x00d0d30e, { esi: s }));
        m.w32(u32(E - 4), 0xffffffff);
      }
      const L = u32(s + 0x5c4);
      m.w32(u32(L + 0xc), m.u32(u32(s + 0x5c8)));
      for (;;) {
        const nd = m.u32(u32(L + 0xc));
        if (nd === 0) break;
        const it = m.u32(nd);
        m.w32(u32(L + 0xc), m.u32(u32(nd + 4)));
        if (it === 0) break;                                           // untested
        if (m.u16(u32(it + 0x46)) === m.u16(u32(it + 0x5a)) && m.u16(u32(it + 0x44)) === m.u16(u32(it + 0x58))) continue;
        const rg = { esi: it, edi: L };
        withRegs(R, rg, () => at(R, u32(E - 0x24), 0x0064fd50, m.u32(0x00d55498), it, m.u32(u32(it + 0x20)), 0));
        withRegs(R, rg, () => at(R, u32(E - 0x24), 0x0064fd50, m.u32(0x00d55498), it, m.u32(u32(it + 0x24)), 0));
      }
      return u32(withRegs(R, { edi: L }, () => at(R, u32(E - 0x18), 0x007d7530, L)));
    } finally {
      done();
    }
  });

  // 007d7530 (thiscall on a list: count word +0, head +4, +8, cursor
  // +0xc): each node from the head: its item (+0) deleted (vf 0 with 1)
  // when set, the node freed (009740b0); then the list cleared. eax 0.
  // Frame: edi at E-4; ebx at E-8, esi at E-0xc when there are nodes.
  def(0x007d7530, 0, 'u32', (R, l) => {
    const m = R.m, E = R.sp;
    l = u32(l);
    saveReg(R, u32(E - 4), 'edi');
    if (m.u32(u32(l + 4)) !== 0) {
      saveReg(R, u32(E - 8), 'ebx');
      saveReg(R, u32(E - 0xc), 'esi');
      let ebx;
      do {
        const nd = m.u32(u32(l + 4));
        ebx = m.u32(u32(nd + 4));
        if (nd !== 0) {
          const it = m.u32(nd);
          const rg = { ebx, esi: nd, edi: l };
          if (it !== 0) withRegs(R, rg, () => vat(R, u32(E - 0x14), it, 0, 1));
          withRegs(R, rg, () => at(R, u32(E - 0x14), 0x009740b0, null, nd));
        }
        m.w32(u32(l + 4), ebx);
      } while (ebx !== 0);
    }
    m.w16(l, 0);
    m.w32(u32(l + 4), 0);
    m.w32(u32(l + 8), 0);
    m.w32(u32(l + 0xc), 0);
    return 0;
  });

  // 007f7a90 (thiscall on the rules' +0x5f0): two static day words made
  // on first use from 009773e0 dates (guard 00d55668 bits 0 and 1):
  // 00d55664 = day of (0x14, 5, 0x7d0, 0), 00d55660 = day of (0x14, 0xb,
  // 0x7d0, 0). Every period: the list +0x28 (count +0x30) from the back,
  // each item whose vf +0xe4(1, 0, -1, 1) is false gets vf +0xd8(1) and
  // vf +0xd8(0). At 12:00: 007f1c50; the registry value of key 00d0d309
  // kept in 00d5565c (guard bit 2); when its 00435a00 is set: on a day
  // divisible by 7 with +0x1c and byte +0x24, 007f73d0, 007f7810 and the
  // list +8 (count word +0xc) sorted (qsort, 4 bytes, 00809fd0); on a day
  // divisible by 50, 007f5920; on the two static days, 007f6d60(+0xc) for
  // each rule group (key 00d0d30c's object, list +0xc, count byte +0x14)
  // whose +0xc is set; on day 0, the list +0x14 (count +0x1c) loses the
  // items whose year word +0x16 is before this year (vf +0x10(i, 1, 0)),
  // is sorted (qsort, 4 bytes, 007f19e0), and the list +0x50 (count word
  // +0x58) loses the items whose word +0 is before this year - 3 (vf
  // +0x10(i, 1, 1)).
  // Frame: SEH at E-0xc .. E-4 (handler 00a7d29a), the date at E-0x14
  // (vtable 00ab53bc), the loop byte at E-0x18; ebx, ebp, esi, edi saved at
  // E-0x1c .. E-0x28.
  def(0x007f7a90, 0, 'u32', (R, s) => {
    const m = R.m, E = R.sp;
    s = u32(s);
    const done = seh(R, E, 0x00a7d29a);
    try {
      saveReg(R, u32(E - 0x1c), 'ebx');
      saveReg(R, u32(E - 0x20), 'ebp');
      saveReg(R, u32(E - 0x24), 'esi');
      saveReg(R, u32(E - 0x28), 'edi');
      const r0 = R.regs || {};
      let ebx = r0.ebx, esi = 0x00ab53bc, edi = r0.edi;
      const RG = () => ({ ebx, ebp: s, esi, edi });
      const A = (sp, addr, ecx, ...a) => u32(withRegs(R, RG(), () => at(R, u32(sp), addr, ecx, ...a)));
      const V = (sp, obj, slot, ...a) => u32(withRegs(R, RG(), () => vat(R, u32(sp), obj, slot, ...a)));
      const G = 0x00d55668;
      const LD = u32(E - 0x14);
      if ((m.u8(G) & 1) === 0) {
        m.w32(G, m.u32(G) | 1);
        m.w32(u32(E - 4), 0);
        m.w32(LD, 0x00ab53bc);
        A(E - 0x3c, 0x009773e0, LD, 0x14, 5, 0x7d0, 0);
        m.w16(0x00d55664, m.u16(u32(LD + 4)));
        m.w32(u32(E - 4), 0xffffffff);
      }
      if ((m.u8(G) & 2) === 0) {
        m.w32(G, m.u32(G) | 2);
        m.w32(u32(E - 4), 1);
        m.w32(LD, 0x00ab53bc);
        A(E - 0x3c, 0x009773e0, LD, 0x14, 0xb, 0x7d0, 0);
        m.w16(0x00d55660, m.u16(u32(LD + 4)));
        m.w32(LD, 0x00ab53bc);
        m.w32(u32(E - 4), 0xffffffff);
      }
      let eax = 0;
      edi = u32(m.u32(u32(s + 0x30)) - 1);
      if ((edi | 0) > -1) {
        ebx = u32(s + 0x28);
        do {
          esi = V(E - 0x30, ebx, 0x24, edi);
          eax = V(E - 0x3c, esi, 0xe4, 1, 0, 0xffffffff, 1);
          if ((eax & 0xff) === 0) {
            V(E - 0x30, esi, 0xd8, 1);
            eax = V(E - 0x30, esi, 0xd8, 0);
          }
          edi = u32(edi - 1);
        } while ((edi | 0) > -1);
      }
      const p = m.u8(PERIOD);
      if (p === 0 || hhmm(p) !== 0x4b0) return eax;
      // 12:00
      A(E - 0x2c, 0x007f1c50, s);
      if ((m.u8(G) & 4) === 0) {
        m.w32(G, m.u32(G) | 4);
        m.w32(u32(E - 4), 2);
        m.w32(0x00d5565c, regKey(R, u32(E - 0x30), 0x00d0d309, RG()));
        m.w32(u32(E - 4), 0xffffffff);
      }
      eax = A(E - 0x2c, 0x00435a00, m.u32(0x00d5565c));
      if ((eax & 0xff) === 0) return eax;                                 // untested
      const day = () => i16(m.u16(DAY));
      if (day() % 7 === 0 && m.u32(u32(s + 0x1c)) !== 0 && m.u8(u32(s + 0x24)) !== 0) {
        A(E - 0x2c, 0x007f73d0, s);
        A(E - 0x2c, 0x007f7810, s);
        const b = m.u32(u32(s + 8)), n = i16(m.u16(u32(s + 0xc)));
        if (b !== 0 && n >= 2) A(E - 0x3c, 0x00a4010e, null, b, u32(n), 4, 0x00809fd0);
      }
      if (day() % 50 === 0) A(E - 0x2c, 0x007f5920, s);
      const d = m.u16(DAY);
      if (d === m.u16(0x00d55664) || d === m.u16(0x00d55660)) {               // untested
        edi = regKey(R, u32(E - 0x30), 0x00d0d30c, RG());
        let bl = 0;
        m.w8(u32(E - 0x18), 0);
        if (i8(m.u8(u32(edi + 0x14))) > 0) {
          esi = u32(edi + 0xc);
          do {
            const g = V(E - 0x30, esi, 0x24, m.u32(u32(E - 0x18)));
            const c = m.u32(u32(g + 0xc));
            if (c !== 0) A(E - 0x30, 0x007f6d60, s, c);
            bl = (bl + 1) & 0xff;
            m.w8(u32(E - 0x18), bl);
          } while (i8(bl) < i8(m.u8(u32(edi + 0x14))));
        }
      }
      if (m.u16(DAY) !== 0) return eax;
      // untested: day 0
      esi = u32(m.u32(u32(s + 0x1c)) - 1);
      let ax = m.u16(YEAR);
      if ((esi | 0) > -1) {
        edi = u32(s + 0x14);
        do {
          const it = V(E - 0x30, edi, 0x24, esi);
          if (m.u16(u32(it + 0x16)) < ax) V(E - 0x38, edi, 0x10, esi, 1, 0);
          esi = u32(esi - 1);
        } while ((esi | 0) > -1);
        ax = m.u16(YEAR);
      }
      const b = m.u32(u32(s + 0x18)), n = m.u32(u32(s + 0x1c));
      if (b !== 0 && (n | 0) >= 2) {
        A(E - 0x3c, 0x00a4010e, null, b, n, 4, 0x007f19e0);
        ax = m.u16(YEAR);
      }
      const lim = (ax - 3) & 0xffff;
      esi = u32(i16(m.u16(u32(s + 0x58))) - 1);
      if ((esi | 0) > -1) {
        edi = u32(s + 0x50);
        do {
          const it = V(E - 0x30, edi, 0x24, esi);
          if (m.u16(it) < lim) V(E - 0x38, edi, 0x10, esi, 1, 1);
          esi = u32(esi - 1);
        } while ((esi | 0) > -1);
      }
      return eax;
    } finally {
      done();
    }
  });

  // 007b64d0 (ACTUAL_COMP vf +0xd8; thiscall; flag; ret 4): the
  // competition's per-period pass over its stages (list +0x70, count byte
  // +0x78; a stage is skipped when missing or its vf +0x48 says so). The
  // registry value of key 00d0d30c is kept in 00d55378 on first use (guard
  // 00d5537c bit 0).
  //   flag set: a stage with byte +0xa clear, or whose vf 8(0) is not 2,
  //     gets vf +0x64.
  //   flag clear: each stage with +0xa set gets vf 8(0); then each such
  //     stage gets vf 8(1), and when that is true: 007f0f70(stage) on
  //     +0x90 (when set), this vf +0x84(stage), and when +0x48's +0x70's
  //     +0x28's +0x50 is set, +0x80's byte +0x2d is 9, vf +0x38, byte
  //     +0xd0 clear and vf +0xe4(1, 0, 0xc, 1): +0x50 vf +0xc(this), then
  //     byte +0xd0 = 1 when vf +0xe4(1, 0, -1, 0); then (true or not) the
  //     stage's vf +0x6c(0). Then, when byte +0x8c is set: if vf
  //     +0xe4(0, 0, -1, 1), (vf +0x24: vf +0x104's vf +0x154(this)), and
  //     vf +0x150 when vf +0xe4(1, 0, -1, 1); byte +0x8c cleared.
  //   Then at 12:00 with the flag clear on the day +0xe8/+0xea: 007c27e0
  //   on vf +0x114 when it is set.
  // The stage index is the low byte of the dword at E-0x10 (the push of
  // ecx left this's upper bytes there), pushed as that dword.
  // Frame: SEH at E-0xc .. E-4 (handler 00a79bae); esi at E-0x14, edi at
  // E-0x18, ebx at E-0x1c, ebp at E-0x20.
  def(0x007b64d0, 1, 'u32', (R, s, flag) => {
    const m = R.m, E = R.sp;
    s = u32(s);
    const done = seh(R, E, 0x00a79bae);
    try {
      m.w32(u32(E - 0x10), s);
      saveReg(R, u32(E - 0x14), 'esi');
      saveReg(R, u32(E - 0x18), 'edi');
      const r0 = R.regs || {};
      let edi = r0.edi, ebx = r0.ebx, ebp = r0.ebp;
      const RG = () => ({ ebx, ebp, esi: s, edi });
      const A = (sp, addr, ecx, ...a) => u32(withRegs(R, RG(), () => at(R, u32(sp), addr, ecx, ...a)));
      const V = (sp, obj, slot, ...a) => u32(withRegs(R, RG(), () => vat(R, u32(sp), obj, slot, ...a)));
      if ((m.u8(0x00d5537c) & 1) === 0) {
        m.w32(0x00d5537c, m.u32(0x00d5537c) | 1);
        m.w32(u32(E - 4), 0);
        m.w32(0x00d55378, regKey(R, u32(E - 0x20), 0x00d0d30c, RG()));
        m.w32(u32(E - 4), 0xffffffff);
      }
      const fl = m.u8(u32(E + 4));
      saveReg(R, u32(E - 0x1c), 'ebx');
      saveReg(R, u32(E - 0x20), 'ebp');
      const IX = u32(E - 0x10);
      const n = () => i8(m.u8(u32(s + 0x78)));
      let bl = 0;
      const low = v => (ebx == null ? null : u32((ebx & ~0xff) | v));
      ebx = low(0);
      m.w8(IX, 0);
      let eax = 0;
      const stage = () => V(E - 0x28, ebp, 0x24, m.u32(IX));
      const step = () => { bl = (bl + 1) & 0xff; ebx = low(bl); m.w8(IX, bl); };
      if (fl !== 0) {
        if (n() > 0) {                                                      // untested: the flag is never set here
          ebp = u32(s + 0x70);
          do {
            edi = stage();
            if (edi !== 0 && (V(E - 0x24, edi, 0x48) & 0xff) === 0) {
              let go = true;
              if (m.u8(u32(edi + 0xa)) === 0) go = (V(E - 0x28, edi, 8, 0) & 0xff) !== 2;
              if (go) V(E - 0x24, edi, 0x64);
            }
            step();
          } while (i8(bl) < n());
        }
      } else {
        if (n() > 0) {
          ebp = u32(s + 0x70);
          do {
            edi = stage();
            if (edi !== 0 && (V(E - 0x24, edi, 0x48) & 0xff) === 0 && m.u8(u32(edi + 0xa)) !== 0) V(E - 0x28, edi, 8, 0);
            step();
          } while (i8(bl) < n());
        }
        bl = 0;
        ebx = low(0);
        m.w8(IX, 0);
        if (n() > 0) {
          ebp = u32(s + 0x70);
          do {
            edi = stage();
            if (edi !== 0 && (V(E - 0x24, edi, 0x48) & 0xff) === 0 && m.u8(u32(edi + 0xa)) !== 0) {
              if ((V(E - 0x28, edi, 8, 1) & 0xff) !== 0) {                 // untested from here to vf +0x6c
                const t90 = m.u32(u32(s + 0x90));
                if (t90 !== 0) A(E - 0x28, 0x007f0f70, t90, edi);
                V(E - 0x28, s, 0x84, edi);
                const a = m.u32(u32(s + 0x48));
                const b = a && m.u32(u32(a + 0x70));
                const c = b && m.u32(u32(b + 0x28));
                if (a && b && c && m.u32(u32(c + 0x50)) !== 0 && m.u8(u32(m.u32(u32(s + 0x80)) + 0x2d)) === 9 &&
                    (V(E - 0x24, s, 0x38) & 0xff) !== 0 && m.u8(u32(s + 0xd0)) === 0 &&
                    (V(E - 0x34, s, 0xe4, 1, 0, 0xc, 1) & 0xff) !== 0) {
                  const g = m.u32(u32(m.u32(u32(m.u32(u32(s + 0x48)) + 0x70)) + 0x28));
                  V(E - 0x28, g ? m.u32(u32(g + 0x50)) : 0, 0xc, s);
                  if ((V(E - 0x34, s, 0xe4, 1, 0, 0xffffffff, 0) & 0xff) !== 0) m.w8(u32(s + 0xd0), 1);
                }
              }
              eax = V(E - 0x28, edi, 0x6c, 0);
            }
            step();
          } while (i8(bl) < n());
        }
        if (m.u8(u32(s + 0x8c)) !== 0) {                                   // untested
          if ((V(E - 0x34, s, 0xe4, 0, 0, 0xffffffff, 1) & 0xff) !== 0) {
            if ((V(E - 0x24, s, 0x24) & 0xff) !== 0) V(E - 0x28, V(E - 0x24, s, 0x104), 0x154, s);
            if ((V(E - 0x34, s, 0xe4, 1, 0, 0xffffffff, 1) & 0xff) !== 0) V(E - 0x24, s, 0x150);
          }
          m.w8(u32(s + 0x8c), 0);
        }
      }
      const p = m.u8(PERIOD);
      if (p !== 0 && hhmm(p) === 0x4b0 && m.u8(u32(E + 4)) === 0 && m.u16(YEAR) === m.u16(u32(s + 0xea)) &&
          m.u16(DAY) === m.u16(u32(s + 0xe8))) {                            // untested
        if (V(E - 0x1c, s, 0x114) !== 0) eax = A(E - 0x1c, 0x007c27e0, V(E - 0x1c, s, 0x114));
      }
      return eax;
    } finally {
      done();
    }
  });

  // 007eca50 (LEAGUE_STAGE vf 8; thiscall; flag; ret 4): the league
  // stage's state for the period (al: 0, 1 or 2). The rules are +0x24
  // (byte +0xe the rounds, +0xd bit 0, +0x10, +0xa, +0xb the teams, +0x34,
  // +0x35); the table rows are +0x1c (72 bytes each, played byte +0x14).
  //   word +0x38 set: 0.
  //   byte +9 set: when +0xa is set, vf +0x70(0, 0, 0, 0) (rules +0xd
  //     bit 0) or byte +0x2a = 1 and 007e9ea0; 2.
  //   else: rules +0x35 not 0xff and +0x34 == 1: +0xa = +9 = 1, 2.
  //   else: the target is the rounds (with rules +0x10: at most (teams-1)
  //     * +0xa); a row short of it, or byte +0x29 set: 0. Otherwise vf
  //     +0x70(0, 0, 0, 0) or 007e9ea0 as above; below the rounds: 1 (with
  //     the flag, rules +0x10 cleared); else +9 = 1, 007ec360(-1, -1, -1,
  //     0), and 2 when +9 is still set, else 0.
  // Frame: ebx at E-4, esi at E-8, edi at E-0xc (from the row check on).
  def(0x007eca50, 1, 'u8', (R, s) => {
    const m = R.m, E = R.sp;
    s = u32(s);
    saveReg(R, u32(E - 4), 'ebx');
    saveReg(R, u32(E - 8), 'esi');
    const r0 = R.regs || {};
    const edx = m.u32(u32(s + 0x24));
    const cl0 = m.u8(u32(edx + 0xe));
    let bl = cl0;
    const ebx = () => (r0.ebx == null ? null : u32((r0.ebx & ~0xff) | bl));
    const RG = () => ({ ebx: ebx(), esi: s, edi: r0.edi });
    const A = (sp, addr, ...a) => withRegs(R, RG(), () => at(R, u32(sp), addr, s, ...a));
    const V = (sp, slot, ...a) => withRegs(R, RG(), () => vat(R, u32(sp), s, slot, ...a));
    if (m.u16(u32(s + 0x38)) !== 0) return 0;
    if (m.u8(u32(s + 9)) !== 0) {
      if (m.u8(u32(s + 0xa)) !== 0) {
        if (m.u8(u32(edx + 0xd)) & 1) V(E - 0x1c, 0x70, 0, 0, 0, 0);
        else {
          m.w8(u32(s + 0x2a), 1);
          A(E - 0xc, 0x007e9ea0);
        }
      }
      return 2;
    }
    if (m.u8(u32(edx + 0x35)) !== 0xff && m.u8(u32(edx + 0x34)) === 1) {     // untested
      m.w8(u32(s + 0xa), 1);
      m.w8(u32(s + 9), 1);
      return 2;
    }
    if (m.u8(u32(edx + 0x10)) !== 0) {
      bl = ((m.u8(u32(edx + 0xb)) - 1) * i8(m.u8(u32(edx + 0xa)))) & 0xff;
      if (i8(bl) > i8(cl0)) bl = cl0;
    }
    saveReg(R, u32(E - 0xc), 'edi');
    if (i8(m.u8(u32(edx + 0xb))) > 0) {
      const rows = m.u32(u32(s + 0x1c));
      let cl = 0;
      do {
        if (i8(m.u8(u32(rows + i8(cl) * 72 + 0x14))) < i8(bl)) return 0;
        cl = (cl + 1) & 0xff;
      } while (i8(cl) < i8(m.u8(u32(m.u32(u32(s + 0x24)) + 0xb))));
    }
    if (m.u8(u32(s + 0x29)) !== 0) return 0;
    if (m.u8(u32(edx + 0xd)) & 1) V(E - 0x20, 0x70, 0, 0, 0, 0);
    else A(E - 0x10, 0x007e9ea0);
    const rl = m.u32(u32(s + 0x24));
    if (i8(bl) < i8(m.u8(u32(rl + 0xe)))) {
      if (m.u8(u32(E + 4)) !== 0) m.w8(u32(rl + 0x10), 0);
      return 1;
    }
    m.w8(u32(s + 9), 1);
    A(E - 0x20, 0x007ec360, 0xffffffff, 0xffffffff, 0xffffffff, 0);
    return m.u8(u32(s + 9)) !== 0 ? 2 : 0;
  });

  // 007ec240 (LEAGUE_STAGE vf +0x64; thiscall): the stage's per-period
  // work. When the rules (+0x24) name a stage of the competition to pass
  // on to (+0x34 set, +0x35 >= 0, below the competition's (vf +0x34)
  // stage count +0x78): 007b7bc0 on vf +0x34(+0x35, -1), then its vf
  // +0x64. At 14:00 on the day word +0x2c: 007eba30. At 15:00 on a day
  // divisible by 3 with word +0x38 set and byte +0xa clear: byte +9 = 0;
  // when the date of the last item of the list +0x30 (+4, 00435020 against
  // today 00d54f98) is not today: vf +0x68 and byte +0xa = 1.
  // Frame: esi at E-4, edi at E-8.
  def(0x007ec240, 0, 'u32', (R, s) => {
    const m = R.m, E = R.sp;
    s = u32(s);
    saveReg(R, u32(E - 4), 'esi');
    saveReg(R, u32(E - 8), 'edi');
    const r0 = R.regs || {};
    let edi = r0.edi == null ? 0 : r0.edi;
    const RG = () => ({ ebx: r0.ebx, ebp: r0.ebp, esi: s, edi });
    const A = (sp, addr, ecx, ...a) => u32(withRegs(R, RG(), () => at(R, u32(sp), addr, ecx, ...a)));
    const V = (sp, obj, slot, ...a) => u32(withRegs(R, RG(), () => vat(R, u32(sp), obj, slot, ...a)));
    let eax = m.u32(u32(s + 0x24));
    if (m.u8(u32(eax + 0x34)) !== 0 && i8(m.u8(u32(eax + 0x35))) >= 0) {          // untested
      const c = V(E - 0xc, s, 0x34);
      const k = i8(m.u8(u32(m.u32(u32(s + 0x24)) + 0x35)));
      if (k < i8(m.u8(u32(c + 0x78)))) {
        const x = V(E - 0x14, s, 0x34, u32(k), 0xffffffff);
        const y = A(E - 0xc, 0x007b7bc0, x);
        eax = V(E - 0xc, y, 0x64);
      }
    }
    if (m.u16(u32(s + 0x2c)) === m.u16(DAY) && hhmm(m.u8(PERIOD)) === 0x578) eax = A(E - 0xc, 0x007eba30, s);   // untested
    const di = m.u16(u32(s + 0x38));
    edi = u32((edi & ~0xffff) | di);
    if (di !== 0 && hhmm(m.u8(PERIOD)) === 0x5dc && i16(m.u16(DAY)) % 3 === 0 && m.u8(u32(s + 0xa)) === 0) {   // untested
      m.w8(u32(s + 9), 0);
      edi = u32(edi - 1);
      const it = V(E - 0x10, u32(s + 0x30), 0x24, edi);
      eax = A(E - 0x10, 0x00435020, u32(it + 4), 0x00d54f98);
      if ((eax & 0xff) === 0) {
        eax = V(E - 0xc, s, 0x68);
        m.w8(u32(s + 0xa), 1);
      }
    }
    return eax;
  });

  // 0081ad30 (GROUP_STAGE vf 8; thiscall; flag; ret 4): 2 when byte +9 is
  // set; else each group (list +0x28, count byte +0x30) gets vf 8(flag),
  // and the first that gives 0 makes it 0; when none does, +9 = 1 and 2.
  // The group index is the low byte of the dword at E-4 (the push of ecx
  // left this there), pushed as that dword.
  // Frame: edi at E-8; ebx, ebp, esi at E-0xc .. E-0x14.
  def(0x0081ad30, 1, 'u8', (R, s, flag) => {
    const m = R.m, E = R.sp;
    s = u32(s);
    m.w32(u32(E - 4), s);
    saveReg(R, u32(E - 8), 'edi');
    if (m.u8(u32(s + 9)) !== 0) return 2;
    saveReg(R, u32(E - 0xc), 'ebx');
    saveReg(R, u32(E - 0x10), 'ebp');
    saveReg(R, u32(E - 0x14), 'esi');
    const r0 = R.regs || {};
    let bl = 0;
    m.w8(u32(E - 4), 0);
    if (i8(m.u8(u32(s + 0x30))) > 0) {
      const ebp = m.u32(u32(E + 4));
      const L = u32(s + 0x28);
      do {
        const rg = { ebx: r0.ebx == null ? null : u32((r0.ebx & ~0xff) | bl), ebp, esi: L, edi: s };
        const g = u32(withRegs(R, rg, () => vat(R, u32(E - 0x1c), L, 0x24, m.u32(u32(E - 4)))));
        const al = u32(withRegs(R, rg, () => vat(R, u32(E - 0x1c), g, 8, ebp))) & 0xff;
        if (al === 0) return 0;
        bl = (bl + 1) & 0xff;
        m.w8(u32(E - 4), bl);
      } while (i8(bl) < i8(m.u8(u32(s + 0x30))));
    }
    m.w8(u32(s + 9), 1);
    return 2;
  });

  // 00819600 (GROUP_STAGE vf +0x64; thiscall): vf +0x64 on each group
  // (list +0x28, count byte +0x30; the index is the low byte of the dword
  // at E-4, which the push of ecx left as this).
  // Frame: ebx at E-8, edi at E-0xc, esi at E-0x10 (when there are groups).
  def(0x00819600, 0, 'u32', (R, s) => {
    const m = R.m, E = R.sp;
    s = u32(s);
    m.w32(u32(E - 4), s);
    saveReg(R, u32(E - 8), 'ebx');
    saveReg(R, u32(E - 0xc), 'edi');
    const r0 = R.regs || {};
    let bl = 0, eax = m.u8(u32(s + 0x30));
    m.w8(u32(E - 4), 0);
    if (i8(m.u8(u32(s + 0x30))) > 0) {
      saveReg(R, u32(E - 0x10), 'esi');
      const L = u32(s + 0x28);
      do {
        const rg = { ebx: r0.ebx == null ? null : u32((r0.ebx & ~0xff) | bl), ebp: r0.ebp, esi: L, edi: s };
        const g = u32(withRegs(R, rg, () => vat(R, u32(E - 0x18), L, 0x24, m.u32(u32(E - 4)))));
        eax = u32(withRegs(R, rg, () => vat(R, u32(E - 0x14), g, 0x64)));
        bl = (bl + 1) & 0xff;
        m.w8(u32(E - 4), bl);
      } while (i8(bl) < i8(m.u8(u32(s + 0x30))));
    }
    return eax;
  });

  // 00811530 (CUP_STAGE vf 8; thiscall; flag unused; ret 4): 2 when byte
  // +9 is set. Else the rounds of +0x1c (list +0xc, count byte +0x14) from
  // the last: one without bit 2 of byte +0x4c gives 0; then a tie of the
  // list +0x20 (count word +0x24, 8 bytes each) with byte +6 = 0xff gives
  // 0; otherwise +9 = 1 and 2. The round index is the byte at E-4 (the
  // push of ecx left this there), pushed as that dword.
  // Frame: esi at E-8, edi at E-0xc (from the tie check on).
  def(0x00811530, 1, 'u8', (R, s) => {
    const m = R.m, E = R.sp;
    s = u32(s);
    m.w32(u32(E - 4), s);
    saveReg(R, u32(E - 8), 'esi');
    if (m.u8(u32(s + 9)) !== 0) return 2;
    const r0 = R.regs || {};
    let k = (m.u8(u32(m.u32(u32(s + 0x1c)) + 0x14)) - 1) & 0xff;
    m.w8(u32(E - 4), k);
    while (i8(k) >= 0) {
      const L = u32(m.u32(u32(s + 0x1c)) + 0xc);
      const x = u32(withRegs(R, { ebx: r0.ebx, ebp: r0.ebp, esi: s, edi: r0.edi }, () => vat(R, u32(E - 0x10), L, 0x24, m.u32(u32(E - 4)))));
      if ((m.u8(u32(x + 0x4c)) & 4) === 0) return 0;
      k = (m.u8(u32(E - 4)) - 1) & 0xff;
      m.w8(u32(E - 4), k);
    }
    saveReg(R, u32(E - 0xc), 'edi');
    const ties = m.u32(u32(s + 0x20));
    for (let i = 0; i < i16(m.u16(u32(s + 0x24))); i++) {
      if (m.u8(u32(ties + i * 8 + 6)) === 0xff) return 0;
    }
    m.w8(u32(s + 9), 1);
    return 2;
  });

  // 00818960 (CUP_STAGE vf +0x64; thiscall): for each round of +0x1c
  // (list +0xc; count from vf +0x70(0)) whose date (+8 day, +0xa year, +0xc
  // period) has come: 008184a0(round) when bit 0 of byte +0x4c is set; and
  // when bit 2 is clear and the date has passed (strictly), 00818850(round).
  // Frame: SEH at E-0xc .. E-4 (handler 00a7e548); an unused date at
  // E-0x18 (vtable 00add61c, year 1900, day 0, period 0); the count byte
  // at E-0x1d; the round index at E-0x1c (pushed as that dword); ebx at
  // E-0x24, edi at E-0x28, esi at E-0x2c.
  def(0x00818960, 0, 'u32', (R, s) => {
    const m = R.m, E = R.sp;
    s = u32(s);
    const done = seh(R, E, 0x00a7e548);
    try {
      saveReg(R, u32(E - 0x24), 'ebx');
      saveReg(R, u32(E - 0x28), 'edi');
      const r0 = R.regs || {};
      m.w16(u32(E - 0x12), 0x76c);
      m.w16(u32(E - 0x14), 0);
      m.w32(u32(E - 0x18), 0x00add61c);
      m.w8(u32(E - 0x10), 0);
      m.w32(u32(E - 4), 0);
      let bl = 0;
      const ebx = () => (r0.ebx == null ? null : u32((r0.ebx & ~0xff) | bl));
      const RG = esi => ({ ebx: ebx(), ebp: r0.ebp, esi, edi: s });
      let eax = u32(withRegs(R, RG(r0.esi), () => vat(R, u32(E - 0x30), s, 0x70, 0)));
      const n = eax & 0xff;
      m.w8(u32(E - 0x1d), n);
      m.w8(u32(E - 0x1c), 0);
      if (i8(n) <= 0) return eax;
      saveReg(R, u32(E - 0x2c), 'esi');
      do {
        const L = u32(m.u32(u32(s + 0x1c)) + 0xc);
        const x = u32(withRegs(R, RG(r0.esi), () => vat(R, u32(E - 0x34), L, 0x24, m.u32(u32(E - 0x1c)))));
        // -1 / 0 / 1: the round's date against today
        const cmp = () => {
          const yr = m.u16(u32(x + 0xa)), y = m.u16(YEAR);
          if (yr !== y) return yr < y ? -1 : 1;
          const dr = i16(m.u16(u32(x + 8))), d = i16(m.u16(DAY));
          if (dr !== d) return dr < d ? -1 : 1;
          const pr = i8(m.u8(u32(x + 0xc))), p = i8(m.u8(PERIOD));
          return pr < p ? -1 : pr > p ? 1 : 0;
        };
        if ((m.u8(u32(x + 0x4c)) & 1) !== 0 && cmp() <= 0) {
          eax = u32(withRegs(R, RG(x), () => at(R, u32(E - 0x34), 0x008184a0, s, x)));
        }
        if ((m.u8(u32(x + 0x4c)) & 4) === 0 && cmp() < 0) {
          eax = u32(withRegs(R, RG(x), () => at(R, u32(E - 0x34), 0x00818850, s, x)));
        }
        bl = (bl + 1) & 0xff;
        m.w8(u32(E - 0x1c), bl);
      } while (i8(bl) < i8(m.u8(u32(E - 0x1d))));
      return eax;
    } finally {
      done();
    }
  });

  // -- the rules' noon work (007d1f00 at 12:00) --------------------------

  // 007ee990 (thiscall on the rules' +0x5dc): from the cursor word +0x20,
  // the items (vf +0x24; count word +8, wrapping to 0) whose day word +0x18
  // is today: 007ee740(item) when the item's +0x10 vf +0x1c(1) says so;
  // stops at the first item of another day or when back at the start.
  // The index is pushed as eax, whose upper half is what the previous
  // call left.
  // Frame: ebx at E-4, esi at E-8, edi at E-0xc.
  def(0x007ee990, 0, 'u32', (R, s) => {
    const m = R.m, E = R.sp;
    s = u32(s);
    saveReg(R, u32(E - 4), 'ebx');
    saveReg(R, u32(E - 8), 'esi');
    saveReg(R, u32(E - 0xc), 'edi');
    const r0 = R.regs || {};
    let eax = m.u16(u32(s + 0x20));
    const ebx = eax;
    let edi = r0.edi;
    const RG = () => ({ ebx, ebp: r0.ebp, esi: s, edi });
    const V = (sp, obj, slot, ...a) => u32(withRegs(R, RG(), () => vat(R, u32(sp), obj, slot, ...a)));
    do {
      edi = V(E - 0x14, s, 0x24, eax);
      eax = u32((edi & ~0xffff) | m.u16(u32(edi + 0x18)));
      if ((eax & 0xffff) !== m.u16(DAY)) return eax;
      eax = V(E - 0x14, m.u32(u32(edi + 0x10)), 0x1c, 1);
      if ((eax & 0xff) !== 0) eax = u32(withRegs(R, RG(), () => at(R, u32(E - 0x14), 0x007ee740, s, edi)));
      m.w16(u32(s + 0x20), m.u16(u32(s + 0x20)) + 1);
      if (!(i16(m.u16(u32(s + 0x20))) < i16(m.u16(u32(s + 8))))) m.w16(u32(s + 0x20), 0);
      eax = u32((eax & ~0xffff) | m.u16(u32(s + 0x20)));
    } while ((eax & 0xffff) !== (ebx & 0xffff));
    return eax;
  });

  // 008b3760 (thiscall on the rules' +0x5e0): on the date +0x14/+0x16,
  // 008b3460 and 008b30c0; on a day divisible by 60, 008b27d0 (a tail
  // jump: entered at this function's entry esp).
  // Frame: esi at E-4.
  def(0x008b3760, 0, 'u32', (R, s) => {
    const m = R.m, E = R.sp;
    s = u32(s);
    saveReg(R, u32(E - 4), 'esi');
    const rg = { esi: s };
    let eax = 0;
    if (m.u16(YEAR) === m.u16(u32(s + 0x16)) && m.u16(DAY) === m.u16(u32(s + 0x14))) {     // untested
      withRegs(R, rg, () => at(R, u32(E - 8), 0x008b3460, s));
      withRegs(R, rg, () => at(R, u32(E - 8), 0x008b30c0, s));
    }
    const d = i16(m.u16(DAY));
    if (d % 60 === 0) return u32(at(R, E, 0x008b27d0, s));                            // untested
    eax = u32(Math.trunc(d / 60));                     // idiv's quotient
    return eax;
  });

  // 007dd6d0 (thiscall on the rules' +0x5e8): on day 0, +0x20/+0x22 and
  // +0x28/+0x2a get the dates 007cee40 makes for last year and this year
  // (into the local at E-8); then 007db380 and 007dd5b0.
  // Frame: the local date at E-8 (8 bytes), esi at E-0xc.
  def(0x007dd6d0, 0, 'u32', (R, s) => {
    const m = R.m, E = R.sp;
    s = u32(s);
    saveReg(R, u32(E - 0xc), 'esi');
    const rg = { esi: s };
    if (m.u16(DAY) === 0) {                                                              // untested
      let r = u32(withRegs(R, rg, () => at(R, u32(E - 0x18), 0x007cee40, null, u32(E - 8), (m.u16(YEAR) - 1) & 0xffff)));
      m.w16(u32(s + 0x22), m.u16(u32(r + 6)));
      m.w16(u32(s + 0x20), m.u16(u32(r + 4)));
      r = u32(withRegs(R, rg, () => at(R, u32(E - 0x20), 0x007cee40, null, u32(E - 8), m.u16(YEAR))));
      m.w16(u32(s + 0x2a), m.u16(u32(r + 6)));
      m.w16(u32(s + 0x28), m.u16(u32(r + 4)));
    }
    withRegs(R, rg, () => at(R, u32(E - 0x10), 0x007db380, s));
    return u32(withRegs(R, rg, () => at(R, u32(E - 0x10), 0x007dd5b0, s)));
  });

  // 0080e980 (thiscall on the rules' +0x5ec): 0080d4b0, 0080e7b0,
  // 0080e540, 008b94c0 on +0x24; on a day divisible by 70, 0080d610; on a
  // day divisible by 150, 0080d8a0 (a tail jump).
  // Frame: esi at E-4.
  def(0x0080e980, 0, 'u32', (R, s) => {
    const m = R.m, E = R.sp;
    s = u32(s);
    saveReg(R, u32(E - 4), 'esi');
    const C = (addr, ecx) => u32(withRegs(R, { esi: s }, () => at(R, u32(E - 8), addr, ecx)));
    C(0x0080d4b0, s);
    C(0x0080e7b0, s);
    C(0x0080e540, s);
    C(0x008b94c0, u32(s + 0x24));
    const d = i16(m.u16(DAY));
    if (d % 70 === 0) C(0x0080d610, s);                                                 // untested
    if (d % 150 === 0) return u32(at(R, E, 0x0080d8a0, s));                            // untested
    return u32(Math.trunc(d / 150));
  });

  // 007fc470 (thiscall on the rules' +0x5f4): 007fc020(today 00d54f98),
  // then 007fc250 (a tail jump).
  // Frame: esi at E-4.
  def(0x007fc470, 0, 'u32', (R, s) => {
    const E = R.sp;
    s = u32(s);
    saveReg(R, u32(E - 4), 'esi');
    withRegs(R, { esi: s }, () => at(R, u32(E - 0xc), 0x007fc020, s, 0x00d54f98));
    return u32(at(R, E, 0x007fc250, s));
  });

  // 007db0b0 (cdecl comparator): the signed words +2 of a and b, a - b
  def(0x007db0b0, 2, 'u32', (R, _c, a, b) => u32(i16(R.m.u16(u32(a + 2))) - i16(R.m.u16(u32(b + 2)))));

  // 007db290 (thiscall on a sorted array: base +4, count word +8, 6-byte
  // items; key, cmp; ret 8): the first item cmp finds equal to key
  // (bsearch through the import 00a400a6, then back while equal), or 0.
  // Frame: edi at E-4, ebx at E-8, ebp at E-0xc, esi at E-0x10.
  def(0x007db290, 2, 'u32', (R, s, key, cmp) => {
    const m = R.m, E = R.sp;
    s = u32(s);
    saveReg(R, u32(E - 4), 'edi');
    const base = m.u32(u32(s + 4));
    if (base === 0) return 0;                                                   // untested
    saveReg(R, u32(E - 8), 'ebx');
    saveReg(R, u32(E - 0xc), 'ebp');
    saveReg(R, u32(E - 0x10), 'esi');
    const rg = { ebx: u32(cmp), ebp: u32(key), edi: s };
    let esi = u32(withRegs(R, rg, () => at(R, u32(E - 0x28), 0x00a400a6, null, u32(key), base,
      u32(i16(m.u16(u32(s + 8)))), 6, u32(cmp))));
    if (esi === 0) return 0;
    while (esi > m.u32(u32(s + 4))) {
      esi = u32(esi - 6);
      const r = u32(withRegs(R, Object.assign({ esi }, rg), () => at(R, u32(E - 0x1c), u32(cmp), null, u32(key), esi)));
      if (r !== 0) return u32(esi + 6);
    }
    return esi;
  });

  // 007db380 (thiscall on the rules' +0x5e8): the registry value of key
  // 00d0d30c kept in 00d554b8 (guard 00d554bc bit 0). For the two numbers
  // 00975ee0 gives for today against +0x1c and +0x24 (kept at E-0x14 and
  // E-0x10), each in 0 .. 0x2cf: the items of the sorted array this (6
  // bytes: rule group byte +0, competition byte +1, word +2 the number,
  // year word +4) with that number (007db290 with the key at E-0x1c, word
  // +2 at E-0x1a, comparator 007db0b0): the group's (vf +0x24 of 00d554b8's
  // +0xc, the group byte pushed as the dword at E-0x20) +0x28 gives
  // 007a71a0(competition byte); when the item's year is before this year,
  // 007fe630(word +2, group) on it and the item's year becomes this year.
  // Frame: SEH at E-0xc .. E-4 (handler 00a7b86e), the loop count at
  // E-0x24; ebx, ebp, esi, edi at E-0x28 .. E-0x34.
  def(0x007db380, 0, 'u32', (R, s) => {
    const m = R.m, E = R.sp;
    s = u32(s);
    const done = seh(R, E, 0x00a7b86e);
    try {
      saveReg(R, u32(E - 0x28), 'ebx');
      saveReg(R, u32(E - 0x2c), 'ebp');
      saveReg(R, u32(E - 0x30), 'esi');
      saveReg(R, u32(E - 0x34), 'edi');
      const r0 = R.regs || {};
      let esi = r0.esi, edi = r0.edi, ebp = r0.ebp;
      const RG = () => ({ ebx: s, ebp, esi, edi });
      const A = (sp, addr, ecx, ...a) => u32(withRegs(R, RG(), () => at(R, u32(sp), addr, ecx, ...a)));
      if ((m.u8(0x00d554bc) & 1) === 0) {
        m.w32(0x00d554bc, m.u32(0x00d554bc) | 1);
        m.w32(u32(E - 4), 0);
        m.w32(0x00d554b8, regKey(R, u32(E - 0x3c), 0x00d0d30c, RG()));
        m.w32(u32(E - 4), 0xffffffff);
      }
      m.w32(u32(E - 0x14), A(E - 0x3c, 0x00975ee0, 0x00d54f98, u32(s + 0x1c)));
      m.w32(u32(E - 0x10), A(E - 0x3c, 0x00975ee0, 0x00d54f98, u32(s + 0x24)));
      ebp = u32(E - 0x14);
      m.w32(u32(E - 0x24), 2);
      let eax = 0;
      do {
        const v = m.u32(ebp);
        if ((v | 0) >= 0 && (v | 0) < 0x2d0) {
          m.w16(u32(E - 0x1a), v & 0xffff);
          esi = A(E - 0x40, 0x007db290, s, u32(E - 0x1c), 0x007db0b0);
          if (esi !== 0) {
            for (;;) {
              m.w8(u32(E - 0x20), m.u8(esi));
              const L = u32(m.u32(0x00d554b8) + 0xc);
              edi = u32(withRegs(R, RG(), () => vat(R, u32(E - 0x3c), L, 0x24, m.u32(u32(E - 0x20)))));
              eax = A(E - 0x3c, 0x007a71a0, m.u32(u32(edi + 0x28)), m.u8(u32(esi + 1)));
              if (m.u16(u32(esi + 4)) < m.u16(YEAR)) {
                A(E - 0x40, 0x007fe630, eax, m.u16(u32(esi + 2)), edi);
                m.w16(u32(esi + 4), m.u16(YEAR));
              }
              esi = u32(esi + 6);
              const end = u32(m.u32(u32(s + 4)) + (i16(m.u16(u32(s + 8))) - 1) * 6);
              if (esi > end) break;
              if (i16(m.u16(u32(esi + 2))) !== i16(m.u16(u32(E - 0x1a)))) break;
            }
          }
        }
        ebp = u32(ebp + 4);
        m.w32(u32(E - 0x24), m.u32(u32(E - 0x24)) - 1);
      } while (m.u32(u32(E - 0x24)) !== 0);
      return eax;
    } finally {
      done();
    }
  });

  // 007fe630 (thiscall; day, group; ret 8): vf +0x1c(i) on the list +4 for
  // each i < byte +0xc; then for each item of the list +0x10 (count byte
  // +0x18) whose word +2 is day: 007fe2e0(i, item, group). The index is
  // the low byte of the dword at E-4 (the push of ecx left this there).
  // Frame: ebx at E-8, esi at E-0xc, edi at E-0x10, ebp at E-0x14.
  def(0x007fe630, 2, 'u32', (R, s, day, grp) => {
    const m = R.m, E = R.sp;
    s = u32(s);
    m.w32(u32(E - 4), s);
    saveReg(R, u32(E - 8), 'ebx');
    saveReg(R, u32(E - 0xc), 'esi');
    saveReg(R, u32(E - 0x10), 'edi');
    const r0 = R.regs || {};
    let bl = 0, edi = r0.edi, ebx = r0.ebx, ebp = r0.ebp;
    const RG = () => ({ ebx, ebp, esi: s, edi });
    let eax = 0;
    m.w8(u32(E - 4), 0);
    if (i8(m.u8(u32(s + 0xc))) > 0) {
      edi = u32(s + 4);
      do {
        ebx = r0.ebx == null ? null : u32((r0.ebx & ~0xff) | bl);
        eax = u32(withRegs(R, RG(), () => vat(R, u32(E - 0x18), edi, 0x1c, m.u32(u32(E - 4)))));
        bl = (bl + 1) & 0xff;
        m.w8(u32(E - 4), bl);
      } while (i8(bl) < i8(m.u8(u32(s + 0xc))));
    }
    m.w8(u32(E - 4), 0);
    if (i8(m.u8(u32(s + 0x18))) > 0) {
      ebx = m.u32(u32(E + 8));
      saveReg(R, u32(E - 0x14), 'ebp');
      ebp = u32(s + 0x10);
      let al = 0;
      do {
        edi = m.u32(u32(E - 4));
        const x = u32(withRegs(R, RG(), () => vat(R, u32(E - 0x1c), ebp, 0x24, edi)));
        if (m.u16(u32(x + 2)) === m.u16(u32(E + 4))) eax = u32(withRegs(R, RG(), () => at(R, u32(E - 0x24), 0x007fe2e0, s, edi, x, ebx)));
        al = (m.u8(u32(E - 4)) + 1) & 0xff;
        m.w8(u32(E - 4), al);
      } while (i8(al) < i8(m.u8(u32(s + 0x18))));
    }
    return eax;
  });

  // 007cec30 (thiscall on a sorted array of pointers: base +4, count word
  // +8; key, cmp; ret 8): as 007db290 with 4-byte items
  // Frame: edi at E-4, ebx at E-8, ebp at E-0xc, esi at E-0x10.
  def(0x007cec30, 2, 'u32', (R, s, key, cmp) => {
    const m = R.m, E = R.sp;
    s = u32(s);
    saveReg(R, u32(E - 4), 'edi');
    const base = m.u32(u32(s + 4));
    if (base === 0) return 0;
    saveReg(R, u32(E - 8), 'ebx');
    saveReg(R, u32(E - 0xc), 'ebp');
    saveReg(R, u32(E - 0x10), 'esi');
    const rg = { ebx: u32(cmp), ebp: u32(key), edi: s };
    let esi = u32(withRegs(R, rg, () => at(R, u32(E - 0x28), 0x00a400a6, null, u32(key), base,
      u32(i16(m.u16(u32(s + 8)))), 4, u32(cmp))));
    if (esi === 0) return 0;
    while (esi > m.u32(u32(s + 4))) {
      esi = u32(esi - 4);
      const r = u32(withRegs(R, Object.assign({ esi }, rg), () => at(R, u32(E - 0x1c), u32(cmp), null, u32(key), esi)));
      if (r !== 0) return u32(esi + 4);
    }
    return esi;
  });

  // 007db1e0 (cdecl comparator of two pointers to item pointers): by the
  // date of the items (+0xa year, unsigned; +8 day, signed): -1, 0 or 1
  def(0x007db1e0, 2, 'u32', (R, _c, pa, pb) => {
    const m = R.m, a = m.u32(u32(pa)), b = m.u32(u32(pb));
    const ya = m.u16(u32(a + 0xa)), yb = m.u16(u32(b + 0xa));
    if (ya < yb) return 0xffffffff;
    if (ya > yb) return 1;
    const da = i16(m.u16(u32(a + 8))), db = i16(m.u16(u32(b + 8)));
    if (da < db) return 0xffffffff;
    return da === db ? 0 : 1;
  });

  // 007dd5b0 (thiscall on the rules' +0x5e8): every item of the sorted
  // array +0xc (007cec30 with comparator 007db1e0) dated today: 007dd150
  // on it, then it is removed from the array (vf +0x10(i, 1, 1), i found by
  // the predicate object at A-0x24, vtable 00c265b8, holding the item; -1
  // when not found). The key is the pointer at A-0x28 to the object at
  // A-0x1c whose +8/+0xa are today's day and year (a date at A-0x18,
  // vtable 00ab53bc). A is the entry esp - 4 aligned down to 8.
  // Frame: the caller's ebp at E-4, SEH at A-0xc .. A-4 (handler
  // 00a7b958); ebx, ebp (E-4), esi, edi at A-0x2c .. A-0x38.
  def(0x007dd5b0, 0, 'u32', (R, s) => {
    const m = R.m, E = R.sp;
    s = u32(s);
    saveReg(R, u32(E - 4), 'ebp');
    const Aa = u32((E - 4) & ~7);
    const sehAt = u32(Aa - 0xc);
    m.w32(u32(Aa - 4), 0xffffffff);
    m.w32(u32(Aa - 8), 0x00a7b958);
    const teb = m.segments.some(g => g.base === TEB);
    if (teb) { m.w32(sehAt, m.u32(TEB)); m.w32(TEB, sehAt); }
    try {
      saveReg(R, u32(Aa - 0x2c), 'ebx');
      m.w32(u32(Aa - 0x30), u32(E - 4));
      saveReg(R, u32(Aa - 0x34), 'esi');
      saveReg(R, u32(Aa - 0x38), 'edi');
      const r0 = R.regs || {};
      let ebx = r0.ebx, edi = r0.edi;
      const esi = u32(s + 0xc);
      const RG = () => ({ ebx, ebp: s, esi, edi });
      const A = (sp, addr, ecx, ...a) => u32(withRegs(R, RG(), () => at(R, u32(sp), addr, ecx, ...a)));
      m.w32(u32(Aa - 0x18), 0x00ab53bc);
      m.w32(u32(Aa - 0x1c), 0);
      m.w32(u32(Aa - 0x28), u32(Aa - 0x1c));
      m.w16(u32(Aa - 0x12), m.u16(YEAR));
      m.w32(u32(Aa - 4), 0);
      m.w16(u32(Aa - 0x14), m.u16(DAY));
      let eax = 0;
      edi = A(Aa - 0x44, 0x007cec30, esi, u32(Aa - 0x28), 0x007db1e0);
      while (edi !== 0) {                                                       // untested from here
        A(Aa - 0x40, 0x007dd150, s, m.u32(edi));
        m.w32(u32(Aa - 0x24), 0x00c265b8);
        m.w32(u32(Aa - 0x20), edi);
        let k = 0xffffffff;
        if (m.u32(u32(esi + 4)) !== 0) {
          ebx = u32(i16(m.u16(u32(esi + 8))) - 1);
          for (let j = 0; (ebx | 0) >= 0 && j <= (ebx | 0); j++) {
            edi = j;
            const al = u32(withRegs(R, RG(), () => vat(R, u32(Aa - 0x40), u32(Aa - 0x24), 0, u32(m.u32(u32(esi + 4)) + j * 4)))) & 0xff;
            if (al !== 0) { k = j; break; }
          }
        }
        edi = k;
        withRegs(R, RG(), () => vat(R, u32(Aa - 0x48), esi, 0x10, k, 1, 1));
        edi = A(Aa - 0x44, 0x007cec30, esi, u32(Aa - 0x28), 0x007db1e0);
        eax = edi;
      }
      return eax;
    } finally {
      if (teb) m.w32(TEB, m.u32(sehAt));
    }
  });

  // an SEH record on a frame aligned to 8 (push ebp; mov ebp, esp; and esp,
  // -8): A = (E-4) & ~7, the record at A-0xc .. A-4 (state -1); the
  // returned function unlinks it
  function sehA(R, E, handler) {
    const m = R.m;
    const Aa = u32((E - 4) & ~7);
    m.w32(u32(Aa - 4), 0xffffffff);
    m.w32(u32(Aa - 8), handler);
    if (!m.segments.some(g => g.base === TEB)) return { Aa, done: () => {} };
    m.w32(u32(Aa - 0xc), m.u32(TEB));
    m.w32(TEB, u32(Aa - 0xc));
    return { Aa, done: () => m.w32(TEB, m.u32(u32(Aa - 0xc))) };
  }

  // 0080d4b0 (thiscall on the rules' +0x5ec): for each date item of the
  // list +0x28 (count byte +0x30; index byte at A-0x28, pushed as that
  // dword) and each club of the club table (00d54edc: the first +0xc list
  // up to its count +0x14, then the main list +0, up to the main count +8
  // taken at the start, kept at A-0x24) for which 00754f30 says so: for -1,
  // 0 and 1, the item moved by that many days (009761a0) into the date at
  // A-0x18 (vtable 00ab53bc); when the club's 00756f90(that date, 5) is
  // above 2, 007dab20(club, date) on the 00428120 object (kept at
  // A-0x20). Then the list's vf +0x18(1, 1).
  // The byte counter is pushed as ax (movsx), over what eax held.
  // Frame: the caller's ebp at E-4; SEH at A-0xc .. A-4 (handler 00a7dfc8);
  // this at A-0x1c; ebx, ebp, esi, edi at A-0x2c .. A-0x38.
  def(0x0080d4b0, 0, 'u32', (R, s) => {
    const m = R.m, E = R.sp;
    s = u32(s);
    saveReg(R, u32(E - 4), 'ebp');
    const { Aa, done } = sehA(R, E, 0x00a7dfc8);
    try {
      saveReg(R, u32(Aa - 0x2c), 'ebx');
      m.w32(u32(Aa - 0x30), u32(E - 4));
      saveReg(R, u32(Aa - 0x34), 'esi');
      saveReg(R, u32(Aa - 0x38), 'edi');
      const r0 = R.regs || {};
      let ebx = s, ebp = u32(E - 4), esi = r0.esi, edi = r0.edi;
      const RG = () => ({ ebx, ebp, esi, edi });
      const A = (sp, addr, ecx, ...a) => u32(withRegs(R, RG(), () => at(R, u32(sp), addr, ecx, ...a)));
      const V = (sp, obj, slot, ...a) => u32(withRegs(R, RG(), () => vat(R, u32(sp), obj, slot, ...a)));
      const T = () => m.u32(0x00d54edc);
      m.w32(u32(Aa - 0x1c), s);
      m.w32(u32(Aa - 0x24), m.u32(u32(m.u32(T()) + 8)));
      m.w32(u32(Aa - 0x18), 0x00ab53bc);
      m.w16(u32(Aa - 0x12), 0x76c);
      m.w16(u32(Aa - 0x14), 0);
      m.w32(u32(Aa - 4), 0);
      let eax = A(Aa - 0x3c, 0x00428120, m.u32(T()));
      m.w32(u32(Aa - 0x20), eax);
      m.w8(u32(Aa - 0x28), 0);
      if (i8(m.u8(u32(s + 0x30))) > 0) {
        do {
          ebp = V(Aa - 0x40, u32(s + 0x28), 0x24, m.u32(u32(Aa - 0x28)));
          for (edi = 0; (edi | 0) < (m.u32(u32(Aa - 0x24)) | 0); edi = u32(edi + 1)) {
            const t = T();
            if ((edi | 0) < (m.u32(u32(t + 0x14)) | 0)) esi = V(Aa - 0x40, u32(t + 0xc), 0x24, edi);
            else if ((edi | 0) < (m.u32(u32(m.u32(t) + 8)) | 0)) esi = V(Aa - 0x40, m.u32(t), 0x24, edi);
            else esi = 0;
            eax = A(Aa - 0x3c, 0x00754f30, esi);
            if ((eax & 0xff) === 0) continue;
            let bl = 0xff;
            do {
              ebx = u32((ebx & ~0xff) | bl);
              eax = u32((eax & 0xffff0000) | (i8(bl) & 0xffff));
              const r = A(Aa - 0x40, 0x009761a0, ebp, eax);
              m.w16(u32(Aa - 0x12), m.u16(u32(r + 6)));
              m.w16(u32(Aa - 0x14), m.u16(u32(r + 4)));
              eax = A(Aa - 0x44, 0x00756f90, esi, u32(Aa - 0x18), 5);
              if (i8(eax & 0xff) > 2) eax = A(Aa - 0x44, 0x007dab20, m.u32(u32(Aa - 0x20)), esi, u32(Aa - 0x18));
              bl = (bl + 1) & 0xff;
            } while (i8(bl) < 2);
            ebx = m.u32(u32(Aa - 0x1c));
          }
          const al = (m.u8(u32(Aa - 0x28)) + 1) & 0xff;
          m.w8(u32(Aa - 0x28), al);
        } while (i8(m.u8(u32(Aa - 0x28))) < i8(m.u8(u32(s + 0x30))));
      }
      return V(Aa - 0x44, u32(s + 0x28), 0x18, 1, 1);
    } finally {
      done();
    }
  });

  // 0080e7b0 (thiscall on the rules' +0x5ec): registry values kept on
  // first use (00d55788 bits 0..2): key 00d0d30c in 00d55784, 00d0d315 in
  // 00d55780, 00d0d309 in 00d5577c. The date D at A-0x24 (vtable 00ab53bc)
  // is 00995c20(9) of today (made at A-0x1c), and for passes 1 and 2 the
  // day before the previous (009762d0(1)). Each pass: the list 007d7150(D,
  // byte 00d25c34) of 00d55784's +8's 007ce5c0 (none: the function ends);
  // each item gets 0080e680(item, pass == 2) on pass 0 when its 007b1b30
  // is clear, on pass 1 when it is set, and always on pass 2; on pass 2
  // with items and 00d5577c's 006e02b0 set, 0062b480(list, 0) on
  // 00d55780.
  // Frame: the caller's ebp at E-4; SEH at A-0xc .. A-4 (handler 00a7e092);
  // this at A-0x28; ebx, ebp, esi, edi at A-0x2c .. A-0x38.
  def(0x0080e7b0, 0, 'u32', (R, s) => {
    const m = R.m, E = R.sp;
    s = u32(s);
    saveReg(R, u32(E - 4), 'ebp');
    const { Aa, done } = sehA(R, E, 0x00a7e092);
    try {
      saveReg(R, u32(Aa - 0x2c), 'ebx');
      m.w32(u32(Aa - 0x30), u32(E - 4));
      saveReg(R, u32(Aa - 0x34), 'esi');
      saveReg(R, u32(Aa - 0x38), 'edi');
      const r0 = R.regs || {};
      let ebx = r0.ebx, ebp = u32(E - 4), esi = 0xffffffff, edi = r0.edi;
      const RG = () => ({ ebx, ebp, esi, edi });
      const A = (sp, addr, ecx, ...a) => u32(withRegs(R, RG(), () => at(R, u32(sp), addr, ecx, ...a)));
      m.w32(u32(Aa - 0x28), s);
      const G = 0x00d55788;
      [[1, 0x00d55784, 0x00d0d30c, 0], [2, 0x00d55780, 0x00d0d315, 1], [4, 0x00d5577c, 0x00d0d309, 2]].forEach(([bit, dst, key, st]) => {
        if ((m.u8(G) & bit) === 0) {
          m.w32(G, m.u32(G) | bit);
          m.w32(u32(Aa - 4), st);
          m.w32(dst, regKey(R, u32(Aa - 0x40), key, RG()));
          m.w32(u32(Aa - 4), esi);
        }
      });
      const D = u32(Aa - 0x24);
      let r = A(Aa - 0x44, 0x00995c20, 0x00d54f98, u32(Aa - 0x1c), 9);
      m.w32(D, 0x00ab53bc);
      m.w16(u32(D + 4), m.u16(u32(r + 4)));
      m.w16(u32(D + 6), m.u16(u32(r + 6)));
      m.w32(u32(Aa - 4), 3);
      m.w32(u32(Aa - 0x1c), 0x00ab53bc);
      let eax = 0;
      for (let bl = 0; bl < 3; bl++) {
        ebx = r0.ebx == null ? null : u32((r0.ebx & ~0xff) | bl);
        if (bl !== 0) {
          r = A(Aa - 0x40, 0x009762d0, D, 1);
          m.w16(u32(D + 6), m.u16(u32(r + 6)));
          m.w16(u32(D + 4), m.u16(u32(r + 4)));
        }
        const x = A(Aa - 0x3c, 0x007ce5c0, m.u32(u32(m.u32(0x00d55784) + 8)));
        esi = A(Aa - 0x44, 0x007d7150, x, D, m.u8(0x00d25c34));
        if (esi === 0) return esi;
        for (ebp = 0; i16(ebp) < i16(m.u16(u32(esi + 8))); ebp = u32(ebp + 1)) {
          edi = u32(withRegs(R, RG(), () => vat(R, u32(Aa - 0x3c), esi, 0x24, ebp)));
          const al = A(Aa - 0x3c, 0x007b1b30, edi) & 0xff;
          if (al !== 0 ? bl !== 1 : bl !== 0) eax = A(Aa - 0x44, 0x0080e680, m.u32(u32(Aa - 0x28)), edi, bl === 2 ? 1 : 0);
        }
        if (bl === 2 && m.u16(u32(esi + 8)) !== 0) {
          if ((A(Aa - 0x3c, 0x006e02b0, m.u32(0x00d5577c)) & 0xff) !== 0) eax = A(Aa - 0x44, 0x0062b480, m.u32(0x00d55780), esi, 0);
        }
      }
      return eax;
    } finally {
      done();
    }
  });

  // 0080e680 (thiscall on the rules' +0x5ec; fixture, flag; ret 8): when
  // the fixture's date (+0x24: day +0x28, year +0x2a, period +0x2c) is not
  // after 00995c20(10) of today (made at E-0xc), for its two clubs (+0x10,
  // +0x18) with byte +0x24 == 1: a club with byte +0xe1 set whose date
  // +0xd8 is at most 14 days off (00975ee0) takes the fixture's day and
  // year when they are later, and with the flag 0080d670(club, fixture)
  // and 0080be80(fixture date); any other gets 0080dcf0(club, fixture, 0,
  // flag).
  // Frame: the club pointer cursor at E-0x14, the count at E-0x10; ebx,
  // ebp, esi at E-0x18 .. E-0x20, edi at E-0x24.
  def(0x0080e680, 2, 'u32', (R, s, fx, flag) => {
    const m = R.m, E = R.sp;
    s = u32(s);
    saveReg(R, u32(E - 0x18), 'ebx');
    saveReg(R, u32(E - 0x1c), 'ebp');
    saveReg(R, u32(E - 0x20), 'esi');
    const r0 = R.regs || {};
    let esi = r0.esi, edi = r0.edi;
    const ebp = u32(m.u32(u32(E + 4)) + 0x24);
    const RG = () => ({ ebx: s, ebp, esi, edi });
    const A = (sp, addr, ecx, ...a) => u32(withRegs(R, RG(), () => at(R, u32(sp), addr, ecx, ...a)));
    let eax = A(E - 0x2c, 0x00995c20, 0x00d54f98, u32(E - 0xc), 0xa);
    const r = eax;
    // the fixture's date against r: > 0 when later
    const yf = m.u16(u32(ebp + 6)), yr = m.u16(u32(r + 6));
    let later;
    if (yf !== yr) later = yf > yr;
    else {
      const df = i16(m.u16(u32(ebp + 4))), dr = i16(m.u16(u32(r + 4)));
      if (df !== dr) later = df > dr;
      else later = i8(m.u8(u32(ebp + 8))) > i8(m.u8(u32(r + 8)));
    }
    if (later) return eax;
    esi = u32(m.u32(u32(E + 4)) + 0x10);
    m.w32(u32(E - 0x14), esi);
    m.w32(u32(E - 0x10), 2);
    saveReg(R, u32(E - 0x24), 'edi');
    do {
      edi = m.u32(m.u32(u32(E - 0x14)));
      if (m.u8(u32(edi + 0x24)) === 1) {
        let other = true;
        if (m.u8(u32(edi + 0xe1)) !== 0) {
          esi = u32(edi + 0xd8);
          eax = A(E - 0x2c, 0x00975ee0, 0x00d54f98, esi);
          if ((eax | 0) <= 0xe) {
            other = false;
            const ya = m.u16(u32(ebp + 6)), yb = m.u16(u32(esi + 6));
            if (ya > yb || (ya === yb && i16(m.u16(u32(ebp + 4))) > i16(m.u16(u32(esi + 4))))) {
              m.w16(u32(esi + 6), m.u16(u32(ebp + 6)));
              m.w16(u32(esi + 4), m.u16(u32(ebp + 4)));
            }
            if (m.u8(u32(E + 8)) !== 0) {
              A(E - 0x30, 0x0080d670, s, edi, m.u32(u32(E + 4)));
              eax = A(E - 0x2c, 0x0080be80, s, ebp);
            }
          }
        }
        if (other) eax = A(E - 0x38, 0x0080dcf0, s, edi, m.u32(u32(E + 4)), 0, m.u32(u32(E + 8)));
      }
      m.w32(u32(E - 0x14), m.u32(u32(E - 0x14)) + 8);
      m.w32(u32(E - 0x10), m.u32(u32(E - 0x10)) - 1);
    } while (m.u32(u32(E - 0x10)) !== 0);
    return eax;
  });

  const api = { PORTS: P, SPEC };
  if (node && module.exports) module.exports = api;
  else root.CMGameDayCr = api;
})(this);
