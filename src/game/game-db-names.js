// W1-G: the PERSON_NAME tables (cm0304.exe 4.1.5). The database load
// 00749ae0 calls the table function 00744e30 three times (00749e8e,
// 00749ea8, 00749ec2), once per name table; each record is a PERSON_NAME
// (0x20 bytes: a string client at +0xc, a u32 at +0x18, a u16 at +0x1c)
// put into one of three holders of the database, chosen by the table's
// +8 value.
//
// 00744e30 is the W1-E table template (game-db-table.js; tools/game-oracle/
// w1g_template_check.py checks it in the exe) with type 0 = slot 0x20,
// constructor 00606830. It runs here as a copy of the template with the
// original's stack depths at the constructor and read calls, as leg F's
// tableLoadF (game-db-club.js) does: the loop body's esp T, the
// constructor entered at T - 4 (T - 8 with an argument), the read method
// at T - 0x1c.
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const u32 = v => v >>> 0;

  const VT_PERSON_NAME = 0x00bf307c;

  // the string members of a record at `offs` constructed (0097ac30), with
  // the original's frame: an exception record (its state counts the members
  // done), the record, the saved registers (ebx, zero from then on, only
  // when `bx`), then the call. rets: the calls' return addresses.
  const TEB = 0x0efe0000;
  function stringsNew(R, p, handler, bx, offs, rets) {
    const m = R.m, E = R.sp, old = R.regs, r = old || {};
    const w = (k, v) => { if (v !== undefined && v !== null) m.w32(u32(E - k), v); };
    const teb = m.segments && m.segments.some(g => g.base === TEB);
    w(4, 0xffffffff); w(8, handler);
    if (teb) { w(0xc, m.u32(TEB)); m.w32(TEB, u32(E - 0xc)); }
    w(0x10, p);
    if (bx) w(0x14, r.ebx);
    w(bx ? 0x18 : 0x14, r.esi);
    const k = bx ? 0x1c : 0x18;
    R.regs = Object.assign({}, r, bx ? { esi: u32(p), ebx: 0 } : { esi: u32(p) });
    R.sp = u32(E - k);
    try {
      offs.forEach((o, i) => { w(4, i); w(k, rets[i]); R.call(0x0097ac30, u32(p + o)); });
    } finally { R.sp = E; R.regs = old; }
    if (teb) m.w32(TEB, m.u32(u32(E - 0xc)));
  }
  // 00606830: PERSON_NAME constructor
  function nameNew(R, p) {
    const m = R.m;
    m.w32(p, VT_PERSON_NAME);
    stringsNew(R, p, 0x00a66e68, false, [0xc], [0x00606863]);
    m.w32(u32(p + 0x18), 0);
    m.w16(u32(p + 0x1c), 0);
    return p;
  }

  // 0072c3a0: the database's name holder for a table's +8 value (0x10:
  // +0x40, 0x11: +0x44, anything else: +0x3c)
  function holderOf(R, db, which) {
    const d = u32(which - 0xf);
    if (d === 1) return R.m.u32(u32(db + 0x40));
    if (d === 2) return R.m.u32(u32(db + 0x44));
    return R.m.u32(u32(db + 0x3c));
  }

  // 00796c00 PERSON_NAME vf3: the string (its vf2), u16 +0x1c, u32 +0x18
  // (failures ignored), the record id read, then the object into the
  // holder's array at index i; +8 = i; returns 1 (al; the upper bytes of
  // eax are the array call's, and no caller reads them)
  function nameRead(R, o, s, _a2, db, a4, i, a6) {
    const m = R.m;
    R.vcall(u32(o + 0xc), 8, s);
    R.call(0x009741b0, s, u32(o + 0x1c));
    R.call(0x00974210, s, u32(o + 0x18));
    R.call(0x0071d0b0, o, s, 0, db, a4, i, a6);
    const h = u32(R.call(0x0072c3a0, db, a4));
    R.vcall(m.u32(h), 0xc, o, i, 1);
    if (o !== 0) m.w32(u32(o + 8), i);
    return 1;
  }

  // 00744e30: the name table (template; type 0 = PERSON_NAME)
  function nameTable(R, table, stream, db, a3, check) {
    const m = R.m;
    const s8 = v => (v << 24) >> 24;
    // (kept inside: the whole-file mutation charges this function only)
    // types 1..12 as in game-db-table.js TYPES: [slot size, constructor,
    // its argument or null, read through the virtual base]
    const TYPES = [null, [0x100, 0x00791550, 1, true], [0x16c, 0x0076e5f0, 1, true], [0x1a4, 0x0079a2f0, 1, true],
      [0xe0, 0x00798010, 1, true], [0x38, 0x00721ef0, null, false], [0x20, 0x00723220, 1, true],
      [0x30, 0x00401680, 1, true], [0xf0, 0x00726de0, 1, true], [0x2a4, 0x00771c90, 1, true],
      [0xd0, 0x00752240, null, false], [0xe8, 0x0078c840, null, false], [0x144, 0x007a1b80, null, false]];
    const vbase = (R, o) => u32(R.m.u32(u32(R.m.u32(u32(o + 4)) + 4)) + o + 4);

    const sp = R.sp;
    const loc = R.alloca(8), COUNT = loc, TYPE = u32(loc + 4);
    const T = R.sp;
    const at = (d, f) => { R.sp = u32(T - d); try { return f(); } finally { R.sp = T; } };
    let keep = 0;
    try {
      R.call(0x00974210, stream, COUNT);
      const n = m.i32(COUNT);
      if (n > 0 && m.i32(u32(m.u32(table) + 8)) < n) R.vcall(m.u32(table), 0xc, 0, u32(n - 1), 1);
      for (let i = 0; i < m.i32(COUNT); i++) {
        if (check & 0xff) {
          const arr = m.u32(table);
          if (i < m.i32(u32(arr + 8)) && (R.vcall(arr, 0x24, i) | 0) === -1) {
            R.vcall(m.u32(table), 0xc, 0, i, 0);
            keep = 0;
          } else keep = 1;
        }
        R.call(0x009741a0, stream, TYPE);
        const t = s8(m.u8(TYPE));
        let obj = 0, viaBase = false;
        if (t === 0) {
          const s = u32(R.call(0x0071d440, 0, 0x20));
          obj = s === 0 ? 0 : u32(at(4, () => R.call(0x00606830, s)));
        } else if (t > 0 && t <= 12) {
          const [size, ctorAddr, arg, vb] = TYPES[t];
          const s = u32(R.call(0x0071d440, 0, size));
          obj = s === 0 ? 0 : u32(at(arg === null ? 4 : 8, () => (arg === null ? R.call(ctorAddr, s) : R.call(ctorAddr, s, arg))));
          viaBase = vb;
        }
        if (obj !== 0) {
          const self = viaBase ? vbase(R, obj) : obj;
          at(0x1c, () => R.vcall(self, 0xc, stream, 1, db, m.u32(u32(table + 8)), i, a3));
        }
        if (keep) R.vcall(m.u32(table), 0xc, 0, i, 1);
      }
    } finally { R.sp = sp; }
    return 1;
  }

  const PORTS = {
    0x00744e30: (R, c, s, db, a3, k) => nameTable(R, c, s, db, a3, k),
    0x00606830: (R, p) => nameNew(R, p),
    0x0072c3a0: (R, db, which) => holderOf(R, db, which),
    0x00796c00: (R, o, ...a) => nameRead(R, o, ...a),
  };

  const api = { PORTS, stringsNew, nameTable, nameNew, nameRead, holderOf };
  if (node && module.exports) module.exports = api;
  else root.CMGameDbNames = api;
})(this);
