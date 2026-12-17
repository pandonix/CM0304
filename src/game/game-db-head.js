// W1-E2: the DATABASE file header and two small pieces next to the table
// loads (cm0304.exe 4.1.5).
//
// 0072be60 runs inside the DATABASE load 00749ae0 (at 00749cd9), after the
// version word is stored at DATABASE +0xae and before the first table
// step: it reads the header fields into the DATABASE. Its four dates are
// SI_DATE objects read through their vf4 (00995a30). 0072cd10 is the
// type-0 constructor of the table loaded by 00748630 (game-db-table.js;
// that table is empty in save 222).
//
// Ports are (R, ecx, ...stack args) on the W1-D runtime (game-rt.js).
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const u32 = v => v >>> 0;

  const VT_SHORT_DATE = 0x00ab53bc;

  // 0072be60 (ecx: the DATABASE; stream, withDates): u32 +0xa4; with
  // withDates the dates +0xd0 and +0xdc, the byte +0xe8 and, from version
  // 0x90 (+0xae), the dates +0xb0 and +0xbc. 0 at the first failed read,
  // else 1.
  function header(R, db, s, withDates) {
    const m = R.m;
    if (!(R.call(0x00974210, s, u32(db + 0xa4)) & 0xff)) return 0;
    if (!(withDates & 0xff)) return 1;
    if (!(R.vcall(u32(db + 0xd0), 0x10, s) & 0xff)) return 0;
    if (!(R.vcall(u32(db + 0xdc), 0x10, s) & 0xff)) return 0;
    if (!(R.call(0x009741a0, s, u32(db + 0xe8)) & 0xff)) return 0;
    if (m.u16(u32(db + 0xae)) < 0x90) return 1;
    if (!(R.vcall(u32(db + 0xb0), 0x10, s) & 0xff)) return 0;
    if (!(R.vcall(u32(db + 0xbc), 0x10, s) & 0xff)) return 0;
    return 1;
  }

  // 00995a30 (SI_DATE vf4): the byte +8 (its result not used), then the
  // short date (009757f0), whose result is returned
  function dateRead(R, d, s) {
    R.call(0x009741a0, s, u32(d + 8));
    return R.call(0x009757f0, d, s);
  }

  // 0072cd10: two short dates (+0x14, +0x1c: day 0, year 0x76c) after the
  // vftable
  function ctor0072cd10(R, p) {
    const m = R.m;
    m.w32(p, 0x00c0cbe8);
    m.w32(p + 0x14, VT_SHORT_DATE);
    m.w16(p + 0x1a, 0x76c);
    m.w16(p + 0x18, 0);
    m.w32(p + 0x1c, VT_SHORT_DATE);
    m.w16(p + 0x22, 0x76c);
    m.w16(p + 0x20, 0);
    return p;
  }

  const PORTS = {
    0x0072be60: (R, c, s, withDates) => header(R, c, s, withDates),
    0x00995a30: (R, c, s) => dateRead(R, c, s),
    0x0072cd10: (R, c) => ctor0072cd10(R, c),
  };

  const api = { PORTS, header, dateRead };
  if (node && module.exports) module.exports = api;
  else root.CMGameDbHead = api;
})(this);
