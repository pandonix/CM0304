// W2C-BR: small functions only a new game reaches (virtual slots of a few
// competitions and rules that Ghidra's list of functions leaves out), ported
// from cm0304.exe 4.1.5 by the disassembly (docs/game-w2c.md, section 10).
// The branches a new game takes inside functions ported before are in those
// functions' own files.
//
// Conventions as in game-day-s10.js: a port is fn(R, ecx, ...stack
// arguments); E is its entry esp; callees are entered at the original's esp
// for the call with the callee-saved registers the original holds then.
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const B = node ? require('./game-rules-base.js') : root.CMGameRulesBase;
  const { at, vat, withRegs, saveReg } = B;

  const u32 = v => v >>> 0;
  const lo = (r, b) => u32((r & ~0xff) | (b & 0xff));

  const P = {};
  const SPEC = {};
  const HIT = new Set();
  const h = k => { HIT.add(k); };
  function def(addr, args, ret, fn) {
    P[addr] = fn;
    SPEC[addr] = { args, ret };
  }
  const RULE = 0x007b4c00, FIRST = 0x007b5ae0;       // a competition's rule of one kind; a club made its first

  // 007d7030 (cdecl; a season's calendar, two dates, a byte, a word, a
  // byte): a stretch of days kept in its list (+0xa8)
  def(0x007d7030, 6, 'none', (R, _, o, from, to, k, n, k2) => {
    const m = R.m, S = u32(R.sp - 4), VT = 0x00ab53bc;
    o = u32(o); from = u32(from); to = u32(to);
    saveReg(R, S, 'esi');
    if (o === 0) return;                                                    // untested
    const r = Object.assign({}, R.regs, { esi: o });
    const p = r.eax = u32(withRegs(R, r, () => at(R, u32(S - 8), 0x009740c0, null, 0x14)));
    if (p === 0) return;                                                    // untested
    m.w32(p, VT); m.w32(u32(p + 8), VT);
    m.w16(u32(p + 6), m.u16(u32(from + 6))); m.w16(u32(p + 4), m.u16(u32(from + 4)));
    m.w16(u32(p + 0xe), m.u16(u32(to + 6))); m.w16(u32(p + 0xc), m.u16(u32(to + 4)));
    m.w8(u32(p + 0x12), k); m.w16(u32(p + 0x10), n); m.w8(u32(p + 0x13), k2);
    withRegs(R, r, () => vat(R, u32(S - 8), u32(o + 0xa8), 4, p));
  });
  // 008a9b60 (vf of a competition): the setting-up that competition
  // 0013db89 shares
  def(0x008a9b60, 0, 'u32', (R, t) => at(R, u32(R.sp - 8), 0x007b7ba0, u32(t), 0x0013db89));
  // 008ab5e0 (vf of a competition): is it past its first season (2003)
  def(0x008ab5e0, 0, 'u32', (R, t) => (R.m.u16(u32(t + 0x7c)) > 0x7d3 ? 1 : 0));
  // 008ac1c0 (vf of a competition): the first club of each nation of its
  // rule is made one of its own
  def(0x008ac1c0, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 4);
    t = u32(t);
    saveReg(R, S, 'esi');
    const r = Object.assign({}, R.regs, { esi: t });
    const A = (addr, ...a) => (r.eax = u32(withRegs(R, r, () => at(R, u32(S - 4 - 4 * a.length), addr, t, ...a))));
    if (A(RULE, 0) === 0) return;                                           // untested
    const first = o => {
      const n = m.u32(u32(A(RULE, 0) + o));
      if (n === 0) return 0;
      const x = m.u32(u32(A(RULE, 0) + o));
      let club = 0;
      if (m.i8(u32(x + 0x60)) > 0) {
        h('c1f5');
        club = r.eax = u32(withRegs(R, r, () => vat(R, u32(S - 8), u32(x + 0x58), 0x24, 0)));
      }
      A(FIRST, club, 0, 1, 0);
      return 1;
    };
    if (first(4)) { if (first(8)) h('c221'); }                              // (the second: untested)
  });

  // 007b9c50 (on a competition; two dates, a byte; ret 0xc): the days
  // between kept in the calendar of each of its entries (+0x84)
  def(0x007b9c50, 3, 'none', (R, t, from, to, k) => {
    const m = R.m, E = R.sp, S = u32(E - 0x10);
    t = u32(t);
    saveReg(R, u32(E - 4), 'esi'); saveReg(R, u32(E - 8), 'edi');
    const r = Object.assign({}, R.regs, { esi: t }), list = () => m.u32(u32(t + 0x84));
    if (list() === 0) withRegs(R, r, () => at(R, u32(E - 0x1c), 0x007b98b0, t, 0, 0xffffffff, 0xffffffff, 0xffffffff));   // untested
    r.edi = 0;
    if (m.i16(u32(list() + 0x20)) <= 0) return;                             // untested
    saveReg(R, u32(E - 0xc), 'ebx'); saveReg(R, S, 'ebp');
    r.ebx = u32(to); r.ebp = u32(from);
    for (let i = 0; i < m.i16(u32(list() + 0x20)); r.edi = ++i) {
      const e = r.eax = u32(withRegs(R, r, () => vat(R, u32(S - 8), u32(list() + 0x18), 0x24, i)));
      withRegs(R, r, () => at(R, u32(S - 0x1c), 0x007d7030, null, m.u32(e), from, to, m.u32(u32(E + 0xc)), m.u16(u32(t + 0xd2)), m.u8(u32(t + 0x8d))));
    }
  });
  // 007bab30 (vf of a competition): the days of its finals, from some days
  // (by its kind) after the first to the last, kept in its entries'
  // calendars
  def(0x007bab30, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x30), A = u32(S + 4), Z = u32(S + 0xc);
    t = u32(t);
    const done = seh(R, E, 0x00a79e80);
    try {
      saveReg(R, S, 'esi');
      m.w32(A, 0x00ab53bc); m.w16(u32(A + 6), 0x76c); m.w16(u32(A + 4), 0);
      m.w32(u32(E - 4), 0);
      m.w16(u32(Z + 6), 0x76c); m.w16(u32(Z + 4), 0); m.w32(Z, 0x00add61c); m.w8(u32(Z + 8), 0);
      m.w8(u32(E - 4), 1);
      if (m.u8(u32(t + 0x78)) === 0) return;                                // untested
      saveReg(R, u32(S - 4), 'ebx');
      const r = Object.assign({}, R.regs, { esi: t });
      const X = (sp, slot, ...a) => (r.eax = u32(withRegs(R, r, () => vat(R, u32(sp - 4 - 4 * a.length), t, slot, ...a))));
      const F = (sp, addr, ecx, ...a) => (r.eax = u32(withRegs(R, r, () => at(R, u32(sp - 4 - 4 * a.length), addr, ecx, ...a))));
      const one = X(S - 4, 0xe8, A, 0xffffffff) & 0xff;
      if (r.ebx !== undefined) r.ebx = lo(r.ebx, one);
      const two = X(S - 4, 0xec, Z, 0xffffffff) & 0xff;
      r.ebx = R.regs ? R.regs.ebx : undefined;
      if (one === 0 || two === 0) throw new Error('0x007bac52 not ported');
      const n = (X(S, 0x58) & 0xff) !== 0 ? 1 : (X(S, 0x4c) & 0xff) !== 0 ? 5 : 3;   // (1, 3: untested)
      h('abeb:' + n);
      const p = F(S, 0x009762d0, A, n);
      m.w16(u32(A + 6), m.u16(u32(p + 6))); m.w16(u32(A + 4), m.u16(u32(p + 4)));
      const q = F(S, 0x00995c20, Z, u32(S + 0x18), 1);
      m.w16(u32(Z + 6), m.u16(u32(q + 6))); m.w16(u32(Z + 4), m.u16(u32(q + 4))); m.w8(u32(Z + 8), m.u8(u32(q + 8)));
      F(S, 0x007b9c50, t, A, Z, 1);
    } finally { done(); }
  });

  // 0089e340 (thiscall on a league): is its year another than 2002 (kind 1);
  // 4 more for kind 2, 0 for the others
  def(0x0089e340, 0, 'u32', (R, t) => {
    const m = R.m, k = m.u8(u32(u32(t) + 0x11c)), n = m.u16(u32(u32(t) + 0x7c)) !== 0x7d2 ? 1 : 0;
    return k === 1 ? n : k === 2 ? n + 4 : u32((R.regs && R.regs.eax || 0) & ~0xff);     // 2, others: untested
  });

  // an SEH record (state -1) at E-0xc .. E-4, linked into fs:[0] where the
  // thread block is mapped
  function seh(R, E, handler) {
    const m = R.m, TEB = 0x0efe0000;
    m.w32(u32(E - 4), 0xffffffff); m.w32(u32(E - 8), handler);
    if (!m.segments.some(g => g.base === TEB)) return () => {};
    m.w32(u32(E - 0xc), m.u32(TEB));
    m.w32(TEB, u32(E - 0xc));
    return () => m.w32(TEB, m.u32(u32(E - 0xc)));
  }

  const api = { PORTS: P, SPEC, HIT };
  if (node) module.exports = api;
  else root.CMGameNewBr = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
