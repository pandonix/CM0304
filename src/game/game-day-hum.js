// W2C: what the game does only for a club somebody manages: the messages it
// sends him. A season without a player never gets here; the runs of
// src/ui/game-worker.js do. Ported from cm0304.exe 4.1.5 by the disassembly
// (docs/game-w2c.md, section 30).
//
// Conventions as in game-day-yr1.js; blocks no call has run are marked
// untested.
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const S08 = node ? require('./game-day-s08.js') : root.CMGameDayS08;
  const { u32, i32, i16, i8, lo, caller, regs, seh, save, NONE } = S08.HELP;

  const P = {};
  const SPEC = {};
  function def(addr, args, ret, fn, extra) {
    P[addr] = fn;
    SPEC[addr] = Object.assign({ args, ret }, extra || {});
  }
  const HIT = new Set();
  const h = k => { HIT.add(k); };
  const MESSAGE = 0x0074b770, READ1 = 0x009741a0, EDITION = 0x00775140;

  // ---- a competition's odds, for a club in it ----------------------------------------
  // (+0x20 the club, +0x24 the odds: a list of eight bytes each, +0x30 .. +0x3c)

  // 0064be00: an empty one
  def(0x0064be00, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    caller(R, u32(E - 4), regs(R, { esi: t })).A(MESSAGE, t);
    m.w32(t, 0x00bfb074); m.w32(u32(t + 4), 0x00bfb068);
    m.w32(u32(t + 0x28), 0); m.w8(u32(t + 0x2c), 0); m.w32(u32(t + 0x24), 0x00bfa8bc);
    m.w32(u32(t + 0x20), 0); m.w16(u32(t + 0x30), 0); m.w8(u32(t + 0x39), 0); m.w32(u32(t + 0x3c), 0);
    m.w32(u32(t + 0x34), 0x3f800000); m.w8(u32(t + 0x38), 0xa);
    return t;
  });

  // ---- a draw, for a club in it --------------------------------------------------------

  // 0054fba0 (a competition's edition, its stage, the round; ret 0xc): the
  // message of 00648b90 filled in. al 1 when all three are there
  def(0x0054fba0, 3, 'u32', (R, t, edition, stage, round) => {
    const m = R.m, E = R.sp;
    t = u32(t); edition = u32(edition); stage = u32(stage); round = u32(round);
    save(R, E, 'ebx', 'esi', 'edi');
    if (edition === 0 || stage === 0 || round === 0) return lo(edition === 0 ? 0 : edition, 0);   // untested
    const r = regs(R, { esi: t, edi: stage, ebx: round }), c = caller(R, u32(E - 0xc), r);
    c.A(0x00775000, u32(t + 0x20), edition);
    m.w32(u32(t + 0x2c), c.X(stage, 0xc));
    m.w32(u32(t + 0x30), m.u32(u32(round + 0x1c)));
    m.w8(u32(t + 0x38), m.u8(u32(stage + 8)));
    m.w8(u32(t + 0x1e), m.u8(u32(t + 0x1e)) | 8);
    m.w8(u32(t + 0x39), m.u8(round));
    m.w8(u32(t + 0x1c), 0xfd);
    m.w8(u32(t + 0x1d), 2);
    return lo(r.eax, 1);
  });

  // 0054fda0 (vf 0x5c: a stream; ret 4): read from it
  def(0x0054fda0, 1, 'u32', (R, t, from) => {
    const E = R.sp;
    t = u32(t); from = u32(from);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { edi: from, esi: t }), c = caller(R, u32(E - 8), r);
    if (c.x(u32(t + 0x24), 8, from) === 0) return lo(r.eax, 0);                   // untested
    if (c.a(READ1, from, u32(t + 0x38)) === 0) return lo(r.eax, 0);               // untested
    r.esi = u32(t + 0x39);
    return lo(r.eax, c.a(READ1, from, u32(t + 0x39)) !== 0 ? 1 : 0);
  });
  // 0054fc00 (vf 0x48: a player; ret 4): is it still of use? Not once the
  // round's last tie has been drawn for good, or there is no such round
  def(0x0054fc00, 1, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'ebx', 'esi', 'edi');
    const r = regs(R, { edi: t, esi: u32(t + 0x20) }), c = caller(R, u32(E - 0xc), r);
    const old = () => {
      h('fc77');
      m.w8(u32(t + 0x1e), m.u8(u32(t + 0x1e)) | 8); m.w8(u32(t + 0x1c), 0xff); m.w8(u32(t + 0x1d), 2);
      return r.eax;
    };
    if (c.A(EDITION, u32(t + 0x20)) === 0) return old();                         // untested
    if (c.x(c.A(EDITION, u32(t + 0x20)), 0x1c, 1) === 0) return old();           // untested
    const stage = r.esi = c.A(0x007b7ca0, c.A(EDITION, u32(t + 0x20)), m.u8(u32(t + 0x38)));
    if (stage === 0) return old();                                               // untested
    const n = m.u8(u32(t + 0x39));
    r.ebx = lo(r.ebx, n);
    if (i8(n) >= i8(c.x(stage, 0x70, 0))) return old();                          // untested
    const round = c.X(stage, 0x74, r.ebx);
    if (round === 0) return old();                                               // untested
    const tie = c.X(stage, 0x78, round, u32(m.u16(u32(round + 0x28)) - 1));
    if (tie === 0 || m.u8(u32(tie + 0x1f)) === 2) return old();                  // untested
    h('fc83');
    return r.eax;
  });
  // 0054fc90 (vf 0x18: a text, somebody, whether it is his own; ret 0xc): its words
  def(0x0054fc90, 3, 'u32', (R, t, zero, text, own) => {
    const E = R.sp;
    t = u32(t); text = u32(text);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { edi: text, esi: t }), c = caller(R, u32(E - 8), r);
    c.A(0x00977690, text, (own & 0xff) !== 0 ? 0x00b0b098 : 0x00b0b054, 0);
    r.esi = u32(t + 0x20);
    c.A(0x00979650, text, 1, u32(t + 0x20), 0);
    return lo(r.eax, 1);
  });
  // 00648be0 (vf 0x3c: a text; ret 4): its heading
  def(0x00648be0, 1, 'u32', (R, t, text) => caller(R, R.sp, regs(R, {})).A(0x00977690, u32(text), 0x00bf9864, 0));
  // 005698c0 (vf 0x50; ret 4): done with
  def(0x005698c0, 1, 'u32', (R, t) => {
    const m = R.m;
    t = u32(t);
    m.w8(u32(t + 0x1e), m.u8(u32(t + 0x1e)) | 8); m.w8(u32(t + 0x1c), 0xff); m.w8(u32(t + 0x1d), 2);
    return lo(regs(R, {}).eax, 1);
  });

  const api = { PORTS: P, SPEC, HIT };
  if (node) module.exports = api;
  else root.CMGameDayHum = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
