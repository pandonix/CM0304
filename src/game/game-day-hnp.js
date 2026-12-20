// W2-HNP: HUMAN_NON_PLAYER_MANAGER's slot-4 handler 006074a0 with its
// time-message body (docs/game-day.md, W2-HNP section), ported from
// cm0304.exe 4.1.5 by its disassembly.
//
//   006074a0  HUMAN_NON_PLAYER_MANAGER slot 4 (whole). W2-H1
//             (game-day-h1.js) ported it up to the body at 006074b6; this
//             file loads after H1's and registers the whole function again
//             (Object.assign in game-load.js: the later one wins), because
//             H1's port does not take the message argument the body needs.
//   00435990  a getter (+0x170) the weekly pass reads
//   00606c20  the weekly pass of the handler: every staff member's +0x13c
//             set to a value
//
// Conventions as in game-day-h1.js: a port is fn(R, ecx, ...stack
// arguments); E is its entry esp; callees are entered at the original's
// esp for the call (`at` / `vat` of game-rules-base.js) with the
// callee-saved registers the original holds then (R.regs); this
// function's own saves are written from the register shadow. Branches the
// day of save 222 does not take are ported from the disassembly and marked
// "untested".
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const B = node ? require('./game-rules-base.js') : root.CMGameRulesBase;
  const { at, vat, withRegs, saveReg } = B;

  const u32 = v => v >>> 0;
  const i16 = v => (v << 16) >> 16;
  const i8 = v => (v << 24) >> 24;
  const lo = (r, b) => u32((r & ~0xff) | (b & 0xff));

  const P = {};
  const SPEC = {};
  function def(addr, args, ret, fn, extra) {
    P[addr] = fn;
    SPEC[addr] = Object.assign({ args, ret }, extra || {});
  }

  const C = (R, sp, regs, addr, ecx, ...args) => withRegs(R, regs, () => at(R, u32(sp), addr, ecx, ...args));
  const V = (R, sp, regs, obj, slot, ...args) => withRegs(R, regs, () => vat(R, u32(sp), u32(obj), slot, ...args));

  const DATE = 0x00d54f98, DAY = 0x00d54f9c, YEAR = 0x00d54f9e;
  const KEY_OBJ = 0x00d0d309;
  const RNG = 0x00982790, RNG_OBJ = 0x00eee510;

  // 00435990 (thiscall): eax = dword +0x170
  def(0x00435990, 0, 'u32', (R, s) => R.m.u32(u32(s + 0x170)));

  // 00606c20 (thiscall on HUMAN_NON_PLAYER_MANAGER; v; ret 4): each element
  // of the list +8 (count short +0x10) gets v at +0x13c. ebx, esi saved at
  // E-4, E-8; ebp, edi at E-0xc, E-0x10 when the list is not empty. eax:
  // the last element, or v when empty (the caller's eax, which pushed it).
  // untested: save 222's two days are not day 7 of the week.
  def(0x00606c20, 1, 'u32', (R, s, v) => {
    const m = R.m, E = R.sp;
    saveReg(R, u32(E - 4), 'ebx');
    saveReg(R, u32(E - 8), 'esi');
    if (i16(m.u16(u32(s + 0x10))) <= 0) return u32(v);
    saveReg(R, u32(E - 0xc), 'ebp');
    saveReg(R, u32(E - 0x10), 'edi');
    const l = u32(s + 8);
    let e = 0;
    for (let i = 0; ; ) {
      e = u32(V(R, E - 0x18, { ebx: u32(s), esi: i, ebp: u32(v), edi: l }, l, 0x24, i));
      i = (i + 1) & 0xffff;
      m.w32(u32(e + 0x13c), u32(v));
      if (!(i16(i) < i16(m.u16(u32(s + 0x10))))) break;
    }
    return e;
  });

  // 006074a0 HUMAN_NON_PLAYER_MANAGER (a, msg; ret 8): frame sub 0x28; ebp
  // saved at E-0x2c, this at E-0x1c. a != 0 returns a. a == 0: the period
  // word of msg (009741b0 into the argument slot E+4); not midnight
  // returns. At midnight (esi saved at E-0x30, ebx at E-0x34, edi at
  // E-0x38):
  //   - the registry value (key 00d0d309) o; when the game date is day 7
  //     of the week (00976090): 00606c20(this, 00435990(o)), i.e. o's
  //     +0x170 into every staff member's +0x13c;
  //   - each staff member x of the list +8 (count short +0x10): when
  //     (x+0xa2 or x+0xa0 == -2) and x+0xb5 bit 1 and x's date (+0xbc day,
  //     +0xbe year) is the game date and x+0xa0 != -2: 0043b220 on the
  //     registry value with a local at E-0x18 (word +0xa0 at E-0x14, dword
  //     0 at E-0x10; the dword at E-0x18 is not written), 0, x, 0xffff8000,
  //     0, 0, 0;
  //   - on day 0 of the year, each non-null staff member: six attributes
  //     moved by a random 00982790(3) and kept in 1..20: five through the
  //     virtual base's getter/setter pairs (+0x16c/+0x18c, +0x164/+0x184,
  //     +0x174/+0x194, +0x17c/+0x19c, +0x170/+0x190), the value kept as a
  //     byte in a slot whose whole dword is passed (E+8, E-0x28, E-0x24,
  //     E-0x20 and the low byte of this at E-0x1c, as the original), and
  //     one directly at +0x14b.
  // eax: 009741b0's when not midnight; else the last call's or this, as
  // the original leaves it.
  def(0x006074a0, 2, 'u32', (R, s, a, msg) => {
    const m = R.m, E = R.sp;
    saveReg(R, u32(E - 0x2c), 'ebp');
    m.w32(u32(E - 0x1c), u32(s));
    if (u32(a) !== 0) return u32(a);
    const r0 = R.regs || {};
    let ebx = r0.ebx, esi = r0.esi, edi = r0.edi, ebp = u32(s);
    const rg = () => ({ ebx, esi, edi, ebp });
    let eax = u32(C(R, E - 0x34, rg(), 0x009741b0, u32(msg), u32(E + 4)));
    if (m.u16(u32(E + 4)) !== 0) return eax;
    saveReg(R, u32(E - 0x30), 'esi');
    const o = u32(C(R, E - 0x38, rg(), 0x009824d0, null, m.u8(KEY_OBJ)));
    esi = o;
    eax = u32(C(R, E - 0x34, rg(), 0x00976090, DATE));
    if ((eax & 0xffff) === 7) {                           // untested
      const v = u32(C(R, E - 0x34, rg(), 0x00435990, o));
      eax = u32(C(R, E - 0x38, rg(), 0x00606c20, u32(s), v));
    }
    saveReg(R, u32(E - 0x34), 'ebx');
    saveReg(R, u32(E - 0x38), 'edi');
    edi = 0;
    if (i16(m.u16(u32(s + 0x10))) > 0) {
      ebx = u32(s + 8);
      ebp = 0xfffffffe;
      do {
        const x = u32(V(R, E - 0x40, rg(), ebx, 0x24, edi));
        esi = x;
        eax = x;
        const a2 = m.u8(u32(x + 0xa2));
        const a0 = m.u16(u32(x + 0xa0));
        if ((a2 !== 0 || a0 === 0xfffe) && (m.u8(u32(x + 0xb5)) & 2) !== 0 &&
            m.u16(u32(x + 0xbe)) === m.u16(YEAR) && m.u16(u32(x + 0xbc)) === m.u16(DAY) &&
            m.u16(u32(x + 0xa0)) !== 0xfffe) {
          const g = u32(C(R, E - 0x40, rg(), 0x009824d0, null, m.u8(KEY_OBJ)));
          m.w16(u32(E - 0x14), m.u16(u32(x + 0xa0)));
          m.w32(u32(E - 0x10), 0);
          C(R, E - 0x58, rg(), 0x0043b220, g, u32(E - 0x18), 0, x, 0xffff8000, 0, 0, 0);
        }
        eax = m.u32(u32(E - 0x1c));
        edi = (edi + 1) & 0xffff;
      } while (i16(edi) < i16(m.u16(u32(eax + 0x10))));
      ebp = eax;
    }
    if (m.u16(DAY) !== 0) return eax;
    // day 0 of the year (untested: save 222's days are 221 and 222)
    edi = 0;
    if (!(i16(m.u16(u32(ebp + 0x10))) > 0)) return eax;
    const clamp = b => (i8(b) < 1 ? 1 : i8(b) > 0x14 ? 0x14 : b & 0xff);
    do {
      const x = u32(V(R, E - 0x40, rg(), u32(ebp + 8), 0x24, edi));
      esi = x;
      eax = x;
      if (x !== 0) {
        const vb = () => u32(x + 4 + m.u32(u32(m.u32(u32(x + 4)) + 4)));
        const rand = () => {
          const r = u32(C(R, E - 0x40, rg(), RNG, RNG_OBJ, 3));
          ebx = lo(ebx === undefined ? 0 : ebx, r);
          return r;
        };
        const pair = (get, set, slot) => {
          const r = rand();
          const g = u32(V(R, E - 0x3c, rg(), vb(), get));
          m.w8(u32(slot), clamp((g + r) & 0xff));
          eax = u32(V(R, E - 0x40, rg(), vb(), set, m.u32(u32(slot))));
        };
        pair(0x16c, 0x18c, E + 8);
        pair(0x164, 0x184, E - 0x28);
        pair(0x174, 0x194, E - 0x24);
        const r = u32(C(R, E - 0x40, rg(), RNG, RNG_OBJ, 3));
        m.w8(u32(x + 0x14b), clamp((m.u8(u32(x + 0x14b)) + r) & 0xff));
        pair(0x17c, 0x19c, E - 0x20);
        pair(0x170, 0x190, E - 0x1c);
      }
      edi = (edi + 1) & 0xffff;
    } while (i16(edi) < i16(m.u16(u32(ebp + 0x10))));
    return eax;
  });

  const api = { PORTS: P, SPEC };
  if (node && module.exports) module.exports = api;
  else root.CMGameDayHnp = api;
})(this);
