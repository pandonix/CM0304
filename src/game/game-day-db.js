// W2-DB: the DATABASE process's slot-4 handler (docs/game-day.md, W2-DB
// section), ported from cm0304.exe 4.1.5 by its disassembly: 007313d0, the
// first handler the time broadcast (009961c0) reaches every period, and the
// constructor of its function-static date (00436900).
//
// 007313d0 does one thing: on one fixed date (a function-static date made
// on first use, compared field by field with the database's own date at
// +0xd0) it sets byte +0xa5 of ten nations (looked up by id with 00418180
// on the database's nation list +0x2c) to 2. On every other period it only
// compares and returns.
//
// Conventions as in game-day-lp.js: a port is fn(R, ecx, ...stack
// arguments); E is its entry esp (R.sp when called, the return address
// slot); callees are entered at the original's esp for the call (`at` of
// game-rules-base.js); the callee-saved registers each callee gets are set
// in the register shadow R.regs as the original holds them, and this
// function's own saves are written from it. Branches the day of save 222
// does not take are ported from the disassembly and marked "untested".
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const B = node ? require('./game-rules-base.js') : root.CMGameRulesBase;
  const { at, withRegs, saveReg } = B;

  const u32 = v => v >>> 0;

  const P = {};
  const SPEC = {};
  function def(addr, args, ret, fn, extra) {
    P[addr] = fn;
    SPEC[addr] = Object.assign({ args, ret }, extra || {});
  }

  const TEB = 0x0efe0000;
  const SI_DATE = 0x00add61c;              // the date vftable 00436900 stores
  const ONCE = 0x00d54e80;                 // the guard of the static date (bit 0)
  const ONCE_DATE = 0x00d54e74;            // the static date (+4 day, +6 year, +8 period)
  const DATE_DTOR = 0x00ab0940;            // its destructor, registered with atexit
  const ATEXIT_TABLE = 0x00f94ea8;         // 00a4011a: the exe's own atexit table, -1 when none
  // the nation ids 007313d0 lists on its stack (E-0x38 .. E-0x14, then -1)
  const NATIONS = [0x2fa, 0x2fb, 0x2fe, 0x305, 0x309, 0x30b, 0x30e, 0x313, 0x31a, 0x31b];

  // an SEH record at E-0xc .. E-4 (state -1), linked into fs:[0] when the
  // thread block is mapped; the returned function unlinks it (as
  // game-day-lp.js)
  function seh(R, E, handler) {
    const m = R.m;
    m.w32(u32(E - 4), 0xffffffff);
    m.w32(u32(E - 8), handler);
    if (!m.segments.some(g => g.base === TEB)) return () => {};
    m.w32(u32(E - 0xc), m.u32(TEB));
    m.w32(TEB, u32(E - 0xc));
    return () => m.w32(TEB, m.u32(u32(E - 0xc)));
  }

  // 00a40140 atexit(fn), as its callers here see it: the exe's own table
  // when it has one (00a405ca -> __dllonexit), else msvcr71 _onexit. The
  // oracle's stand-ins (gamevm.py) keep nothing: _onexit returns fn
  // (non-zero, so atexit returns 0), __dllonexit returns 0 (atexit -1).
  // Only the read of the table pointer is left (as game-util.js). Not a
  // traced call: _onexit is reached by a jump.
  function atexit(R, fn) {
    void fn;
    return R.m.u32(ATEXIT_TABLE) === 0xffffffff ? 0 : 0xffffffff;
  }

  // 00436900 (thiscall; a, b, c, d, e; ret 0x14): a date (SI_DATE
  // 00add61c) built as year 1900, day 0, then set by 00995770(a, b, c, d,
  // e) (the time code a, day b, month c, year d, weekday e). Returns this.
  // Frame: SEH at E-0xc .. E-4 (handler 00a42cf8, state 0 from the first
  // store on), this at E-0x10, the caller's esi at E-0x14; the call to
  // 00995770 is entered at E-0x2c.
  def(0x00436900, 5, 'u32', (R, t, a, b, c, d, e) => {
    const m = R.m;
    const E = R.sp;
    const done = seh(R, E, 0x00a42cf8);
    try {
      saveReg(R, u32(E - 0x14), 'esi');
      m.w32(u32(E - 0x10), u32(t));
      m.w16(u32(t + 6), 0x76c);
      m.w16(u32(t + 4), 0);
      m.w32(u32(E - 4), 0);
      m.w32(u32(t), SI_DATE);
      withRegs(R, { esi: u32(t) }, () => at(R, u32(E - 0x2c), 0x00995770, u32(t), a, b, c, d, e));
      return u32(t);
    } finally {
      done();
    }
  });

  // 007313d0 (thiscall on the DATABASE process; a, msg; ret 8): slot 4,
  // the time message. Only a == 0 with byte +0xac set goes on (otherwise
  // eax is a, with al = +0xac when a == 0). The static date at 00d54e74 is
  // made on first use (guard 00d54e80 bit 0; 00436900 with time code 0, day
  // 1, month 4, year 2004, weekday 0; its destructor 00ab0940 registered
  // with atexit). When its period byte (+8), day (+4) and year (+6) equal
  // the database's +0xd8, +0xd4, +0xd6, each nation of NATIONS found by
  // 00418180 on +0x2c gets byte +0xa5 = 2, and eax ends as the list's -1.
  // Otherwise eax is the period byte in al over 1 (or over atexit's
  // result on the first call).
  // Frame: SEH at E-0xc .. E-4 (handler 00a73ace), the caller's esi at
  // E-0x3c, ebx at E-0x40 (date branch); the id list at E-0x38 .. E-0x10.
  def(0x007313d0, 2, 'u32', (R, s, a) => {
    const m = R.m;
    const E = R.sp;
    const done = seh(R, E, 0x00a73ace);
    try {
      saveReg(R, u32(E - 0x3c), 'esi');
      if (u32(a) !== 0) return u32(a);
      const flag = m.u8(u32(s + 0xac));
      if (flag === 0) return u32((a & ~0xff) | flag);
      let eax = 1;
      if ((m.u8(ONCE) & 1) === 0) {
        // the day's one step (the first call) takes this
        m.w32(ONCE, m.u32(ONCE) | 1);
        m.w32(u32(E - 4), 0);
        withRegs(R, { esi: u32(s) }, () => at(R, u32(E - 0x54), 0x00436900, ONCE_DATE, 0, 1, 4, 0x7d4, 0));
        m.w32(u32(E - 0x40), DATE_DTOR);
        eax = atexit(R, DATE_DTOR);
        m.w32(u32(E - 4), 0xffffffff);
      }
      const p = m.u8(u32(ONCE_DATE + 8));
      eax = u32((eax & ~0xff) | p);
      if (p !== m.u8(u32(s + 0xd8))) return eax;
      // the day of save 222 returns above; the rest is checked by the
      // original's variants of the step (w2db_cases.py: day, year, match)
      if (m.u16(u32(ONCE_DATE + 4)) !== m.u16(u32(s + 0xd4))) return eax;
      if (m.u16(u32(ONCE_DATE + 6)) !== m.u16(u32(s + 0xd6))) return eax;
      saveReg(R, u32(E - 0x40), 'ebx');
      NATIONS.forEach((id, i) => m.w32(u32(E - 0x38 + 4 * i), id));
      m.w32(u32(E - 0x10), 0xffffffff);
      const list = m.u32(u32(s + 0x2c));
      const hi = R.regs && R.regs.ebx != null ? R.regs.ebx & ~0xff : null;   // bl is the index
      NATIONS.forEach((id, i) => {
        const ebx = hi === null ? null : u32(hi | i);
        const n = u32(withRegs(R, { ebx, esi: u32(s) }, () => at(R, u32(E - 0x48), 0x00418180, list, id)));
        if (n !== 0) m.w8(u32(n + 0xa5), 2);       // untested: n == 0 (every id is found)
      });
      return 0xffffffff;
    } finally {
      done();
    }
  });

  const api = { PORTS: P, SPEC, NATIONS };
  if (node && module.exports) module.exports = api;
  else root.CMGameDayDb = api;
})(this);
