// W2-S11: small ones that the later parts of the recordings of saves 222
// and 2007-205 reach, ported from cm0304.exe 4.1.5 by the disassembly
// (docs/game-day.md, section 63): the search 006179c0, and how many places
// a competition of one kind gives (0089e320, 0089e370, asked by 0089e390 of
// game-day-s10.js). The larger functions of the same days are in
// game-day-s10.js; this stream's test runs those on its own recorded calls.
//
// A port is fn(R, ecx, ...stack arguments), as in game-day-clb.js. What no
// recording reaches stops: no(address).
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const u32 = v => v >>> 0;

  const P = {};
  const SPEC = {};
  const HIT = new Set();                // (the branch labels taken: none here)
  function def(addr, args, ret, fn) {
    P[addr] = fn;
    SPEC[addr] = { args, ret };
  }
  const no = a => { throw new Error('0x' + a.toString(16).padStart(8, '0') + ' not ported'); };

  // 006179c0 (thiscall on a search: +4 the address of what is sought; the
  // address of one): is it that one
  def(0x006179c0, 1, 'u32', (R, t, a) => { const m = R.m; return m.u32(u32(a)) === m.u32(m.u32(u32(u32(t) + 4))) ? 1 : 0; });
  // 0089e320, 0089e370 (thiscall on a competition): ten for its first kind
  // (+0x11c); no recording has another
  for (const [a, other] of [[0x0089e320, 0x0089e32d], [0x0089e370, 0x0089e37d]]) {
    def(a, 0, 'u8', (R, t) => (R.m.u8(u32(t + 0x11c)) === 1 ? 0xa : no(other)));
  }
  const api = { PORTS: P, SPEC, HIT };
  if (node) module.exports = api;
  else root.CMGameDayS11 = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
