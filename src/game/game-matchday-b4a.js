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
  const { at, vat } = B;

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
    const m = R.m;
    if (m.u32(t) !== 0) return m.u32(t);
    const E = R.sp;
    const p = u32(at(R, u32(E - 0x1c), NEW, null, 0x2c));
    const o = p !== 0 ? u32(at(R, u32(E - 0x18), 0x00785460, p)) : 0;
    m.w32(t, o);
    return o;
  });
  // 00769100 (thiscall): the object at +0x2c (made on first use: new 0x1c,
  // 00797860; untested), then its 00796f10; 0 when there is none
  def(0x00769100, 0, 'u32', (R, t) => {
    const m = R.m;
    const E = R.sp;
    if (m.u32(u32(t + 0x2c)) === 0) {
      const p = u32(at(R, u32(E - 0x1c), NEW, null, 0x1c));
      m.w32(u32(t + 0x2c), p !== 0 ? u32(at(R, u32(E - 0x18), 0x00797860, p)) : 0);
    }
    const o = m.u32(u32(t + 0x2c));
    if (o === 0) return 0;
    return at(R, u32(E - 0x14), 0x00796f10, o);
  });
  // 007723d0 / 007724a0 (thiscall; date): with date 0 the u16 at +0x4e /
  // +0x4c (only ax is set; the callers read ax). Otherwise a count of days
  // through 007722a0 / 007722e0: not ported, not reached on the saves.
  def(0x007723d0, 1, 'u16', (R, t, d) => {
    if (u32(d) !== 0) throw new Rt.Unported('007723d0: the date branch (007722a0)');
    return R.m.u16(u32(t + 0x4e));
  });
  def(0x007724a0, 1, 'u16', (R, t, d) => {
    if (u32(d) !== 0) throw new Rt.Unported('007724a0: the date branch (007722e0)');
    return R.m.u16(u32(t + 0x4c));
  });

  // 00609ae0 (thiscall; flags): first the six function-static dates at
  // 00d51758, 00d51750, 00d51748, 00d51740, 00d51738, 00d51730 (guard bits
  // 1 .. 0x20 of 00d51760; each made as year 1900, day 0, its destructor
  // registered with atexit). Then the days from the date of 00769100's
  // object (007ce5c0) to the game date (00975770; 300 when there is no
  // object). With flag bit 0 set and 0 days it returns (eax 0).
  // The rest of the function (4.9 KB: the vf +0x11c / +0x28 / +0x90 calls,
  // the contract and holiday dates, 0076aa30 / 0076aa60) is not ported: the
  // 3 traced calls on 2007-205 all return at that first test.
  const STATICS = [[1, 0x00d51758], [2, 0x00d51750], [4, 0x00d51748], [8, 0x00d51740],
    [0x10, 0x00d51738], [0x20, 0x00d51730]];
  def(0x00609ae0, 1, 'u32', (R, t, flags) => {
    const m = R.m;
    const E = R.sp;
    const sp = u32(E - 0x5c);
    for (const [bit, obj] of STATICS) {
      if ((m.u8(0x00d51760) & bit) !== 0) continue;
      m.w32(0x00d51760, m.u32(0x00d51760) | bit);
      m.w32(obj, SI_SHORT_DATE);
      m.w16(u32(obj + 6), 0x76c);
      m.w16(u32(obj + 4), 0);
      m.u32(0x00f94ea8);                    // 00a40140 atexit: the stand-in of game-util.js
    }
    const o = u32(at(R, sp, 0x00769100, t));
    let days = 0x12c;
    if (o !== 0) {
      const d = u32(at(R, sp, 0x007ce5c0, o));
      days = u32(at(R, u32(E - 0x60), 0x00975770, GAME_DATE, d));
    }
    if ((flags & 1) !== 0 && days === 0) return 0;
    throw new Rt.Unported('00609ae0: the body past the first test (0x00609cd1)');
  });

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
