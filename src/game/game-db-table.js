// W1-E: the database table loaders under 00749ae0 (cm0304.exe 4.1.5).
//
// Every table function is one template (tools/game-oracle/
// w1e_template_check.py checks this in the exe): ecx is the table (+0 its
// record array, +8 a value passed on to every read), the arguments are
// (stream, database, a3, check). It reads a u32 count, makes the array at
// least that long (array vf3 with index count - 1), then for each record:
//   * with `check`: an index inside the array whose array vf9 answers -1 is
//     cleared first (array vf3 with 0, i, 0); otherwise the record is put
//     back afterwards (array vf3 with 0, i, 1);
//   * a type byte and a 13-way switch: a pool slot (0071d440) of the type's
//     size, the type's constructor, then the object's read method (vf3, at
//     +0xc of its vftable, through the virtual base for the person-like
//     types) with (stream, 1, database, table +8, i, a3).
// Only the type-0 case differs between instances: its slot size and its
// constructor (called, or inlined as a few stores). Types 1..12 are the
// person-table classes (leg H); their constructors are called by address
// and throw Unported until ported. The function always returns 1.
//
// Locals: the count and the type byte live in the runtime's stack; when a
// read fails they keep what was there (the original's uninitialised stack:
// see the note in tableLoad).
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const u32 = v => v >>> 0;

  // types 1..12: [slot size, constructor, its argument or null (no
  // argument), read through the virtual base]
  const TYPES = [
    null,
    [0x100, 0x00791550, 1, true],
    [0x16c, 0x0076e5f0, 1, true],
    [0x1a4, 0x0079a2f0, 1, true],
    [0xe0, 0x00798010, 1, true],
    [0x38, 0x00721ef0, null, false],
    [0x20, 0x00723220, 1, true],
    [0x30, 0x00401680, 1, true],
    [0xf0, 0x00726de0, 1, true],
    [0x2a4, 0x00771c90, 1, true],
    [0xd0, 0x00752240, null, false],
    [0xe8, 0x0078c840, null, false],
    [0x144, 0x007a1b80, null, false],
  ];

  // the inline type-0 constructors: stores into the fresh slot
  const w8 = (o, v) => (R, p) => R.m.w8(u32(p + o), v);
  const w16 = (o, v) => (R, p) => R.m.w16(u32(p + o), v);
  const w32 = (o, v) => (R, p) => R.m.w32(u32(p + o), v);
  const inline = (...st) => (R, p) => { for (const f of st) f(R, p); return p; };
  const ctor = addr => (R, p) => R.call(addr, p);

  // instance -> [type-0 slot size, constructor (R, slot) -> object]
  const INSTANCES = {
    0x00742600: [0x60, ctor(0x0074c1e0)],          // AWARD
    0x00743a20: [0x74, ctor(0x00775d90)],          // CONTINENT
    0x00743e20: [0x38, ctor(0x0042e2a0)],          // INJURY
    0x00744220: [0x40, ctor(0x00552220)],          // MEDIA_SOURCE
    0x00744620: [0x2c, ctor(0x00401370)],          // LANGUAGE
    0x00745230: [0x20, inline(w32(0, 0x00adc750), w32(0x10, 0), w8(0x14, 0), w8(0x18, 0), w32(0xc, 0x00adc720))],   // PLAYER_TYPE
    0x00745640: [0x30, ctor(0x004e08a0)],          // REGION
    0x00745a40: [0x30, ctor(0x0072bd60)],          // SPONSOR
    0x00746240: [0x40, ctor(0x00461440)],          // STAGE_NAME
    0x00746640: [0x28, inline(w32(0xc, 0x00ab534c), w32(0, 0x00c0c588), w32(0xc, 0x00c0c578))],   // COMP_HISTORY
    0x00746e40: [0x28, inline(w32(0, 0x00c0c660))],                  // NON_PLAYING_DATA
    0x00747230: [0x50, inline(w32(0, 0x00c02c44), w8(0x4e, 0))],     // PLAYING_DATA
    0x00747630: [0x14, inline(w32(0, 0x00bfcb10), w8(0x13, 0), w8(0x12, 0), w8(0x11, 0), w8(0x10, 0),
      w8(0xf, 0), w8(0xe, 0), w8(0xd, 0), w8(0xc, 0))],               // PERSON_DATA
    0x00747a40: [0x34, ctor(0x007a1a40)],          // STADIUM_CHANGE
    0x00747e40: [0x70, ctor(0x0072bcf0)],          // WEATHER
    0x00748630: [0x24, ctor(0x0072cd10)],          // (no records in save 222)
    0x00748a20: [0x28, ctor(0x0072cd60)],          // STARTING_INJURY
    0x00748e10: [0x14, inline(w32(0, 0x00c0c628))],                  // STARTING_CONFIDENCE
    0x00749200: [0x28, inline(w32(0, 0x00c0cc20), w32(0x14, 0x00ab53bc), w16(0x1a, 0x76c), w16(0x18, 0))],  // (no records)
    0x00749610: [0x1c, inline(w32(0, 0x00c0c644))],                  // (no records)
  };

  // the read method's `this`: the object, or for the person-like types its
  // virtual base (obj + 4 + [[obj + 4] + 4])
  function vbase(R, o) {
    return u32(R.m.u32(u32(R.m.u32(o + 4) + 4)) + o + 4);
  }

  function tableLoad(R, inst, table, stream, db, a3, check) {
    const m = R.m;
    const [size0, make0] = INSTANCES[inst];
    const sp = R.sp;
    // the original's locals: count (u32) and type byte; 0xcd as in a
    // fresh frame (a failed read leaves them as they were: in the original
    // the stack's old contents, which this does not reproduce)
    const loc = R.alloca(8), COUNT = loc, TYPE = u32(loc + 4);
    let keep = 0;
    try {
      R.call(0x00974210, stream, COUNT);
      let n = m.i32(COUNT);
      if (n > 0 && m.i32(u32(m.u32(table) + 8)) < n) R.vcall(m.u32(table), 0xc, 0, u32(n - 1), 1);
      for (let i = 0; i < m.i32(COUNT); i++) {
        if (check & 0xff) {
          const arr = m.u32(table);
          if (i < m.i32(arr + 8) && u32(R.vcall(arr, 0x24, i)) === 0xffffffff) {
            R.vcall(m.u32(table), 0xc, 0, i, 0);
            keep = 0;
          } else keep = 1;
        }
        R.call(0x009741a0, stream, TYPE);
        const t = (m.u8(TYPE) << 24) >> 24;
        let obj = 0, viaBase = false;
        if (t === 0) {
          const s = R.call(0x0071d440, 0, size0);
          obj = s === 0 ? 0 : u32(make0(R, s));
        } else if (t > 0 && t <= 12) {
          const [size, ctorAddr, arg, vb] = TYPES[t];
          const s = R.call(0x0071d440, 0, size);
          obj = s === 0 ? 0 : u32(arg === null ? R.call(ctorAddr, s) : R.call(ctorAddr, s, arg));
          viaBase = vb;
        }
        if (obj !== 0) {
          const self = viaBase ? vbase(R, obj) : obj;
          R.vcall(self, 0xc, stream, 1, db, m.u32(table + 8), i, a3);
        }
        if (keep) R.vcall(m.u32(table), 0xc, 0, i, 1);
      }
    } finally { R.sp = sp; }
    return 1;
  }

  const PORTS = {};
  for (const a of Object.keys(INSTANCES)) {
    const inst = Number(a);
    PORTS[inst] = (R, c, stream, db, a3, check) => tableLoad(R, inst, c, stream, db, a3, check);
  }

  const api = { PORTS, INSTANCES, TYPES, tableLoad };
  if (node && module.exports) module.exports = api;
  else root.CMGameDbTable = api;
})(this);
