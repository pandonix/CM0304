// W1-H: the people table 00742a00 (cm0304.exe 4.1.5) and its classes.
//
// The people table is the W1-E template (game-db-table.js; tools/game-oracle/
// w1h_template_check.py checks it in the exe) whose records are the person
// types 1..9 of the template's switch:
//   1 ACTUAL_NON_PLAYER (0x100, 00791550, leg E), read 0078ff00
//   2 ACTUAL_PLAYER (0x16c, 0076e5f0), read 0076df50
//   3 ACTUAL_PLAYER_AND_NON_PLAYER (0x1a4, 0079a2f0), read 00799fc0
//   4 OFFICIAL (0xe0, 00798010), read 00797ab0
//   5 RETIRED_PERSON (0x38, 00721ef0), read 00796e30
//   6 (0x20, 00723220), read 0079c470; 8 (0xf0, 00726de0), read 0079c8a0:
//     not in save 222, ported for the targeted cases
//   7 VIRTUAL_PLAYER (0x30, 00401680), read 0072a010
//   9 HUMAN_NON_PLAYER (0x2a4, 00771c90), read 00771570
// and type 0 an inline 0x14-byte object. Types 10..12 (TEAM, NATIONAL_TEAM,
// LEAGUE_BODY_CLUB) are the TEAM table's (game-db-team.js) and leg F's.
//
// The person classes use virtual bases: the template calls vf3 of the
// object's PERSON part (obj + 4 + [[obj + 4] + 4]); that vftable's vf3 is a
// thunk that subtracts the displacement stored just below the PERSON part
// and jumps to the class's read.
//
// Read methods are (this, stream, a2, database, table +8, index, a6) as in
// game-db-club.js; they return 1, or 0 when a checked read fails. Frame
// locals and stack depths as in game-db-team.js (frame, at, argSlot).
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const Team = node ? require('./game-db-team.js') : root.CMGameDbTeam;
  const Rt = node ? require('./game-rt.js') : root.CMGameRt;
  const { frame, argSlot, at } = Team;
  const u32 = v => v >>> 0;
  const s8 = v => (v << 24) >> 24;
  const s16 = v => (v << 16) >> 16;

  const VERSION = 0x00d54f76;               // the global DATABASE +0xae
  const VT_STRING_CLIENT = 0x00ab53ac, VT_SHORT_DATE = 0x00ab53bc;
  const NEW_HANDLER_THIS = 0x00eecc70;

  const r8 = (R, s, p) => R.call(0x009741a0, s, u32(p)) & 0xff;
  const r16 = (R, s, p) => R.call(0x009741b0, s, u32(p)) & 0xff;
  const r16b = (R, s, p) => R.call(0x009741e0, s, u32(p)) & 0xff;
  const r32 = (R, s, p) => R.call(0x00974210, s, u32(p)) & 0xff;
  const r32t = (R, s, p) => R.call(0x00974250, s, u32(p)) & 0xff;
  const dbv = (R, db) => R.m.u16(u32(db + 0xae));
  const gver = R => R.m.u16(VERSION);
  const newMem = (R, n) => u32(R.call(0x009740c0, 0, n));
  // [[p] + k]: an entry of the virtual-base table whose address is at p
  const vbt = (R, p, k) => R.m.u32(u32(R.m.u32(u32(p)) + k));

  // -- the H table instances ------------------------------------------------------
  // The template (as game-db-club.js tableLoadF: the original's stack depths
  // at the constructor and read calls) with these type-0 cases.
  const H_INSTANCES = {
    // people: the inline 0x14 object (a STRING_CLIENT-derived text at +0xc)
    0x00742a00: [0x14, (R, p) => {
      R.m.w32(p + 0xc, VT_STRING_CLIENT); R.m.w32(p, 0x00ab545c);
      R.m.w32(p + 0xc, 0x00ab544c); R.m.w8(p + 0x10, 0); return p;
    }, true],
    // TEAM: TEAM_BASE 0044bab0
    0x00746a40: [0x28, 0x0044bab0, false],
  };
  // types 1..12 as in game-db-table.js TYPES
  const TYPES = [null, [0x100, 0x00791550, 1, true], [0x16c, 0x0076e5f0, 1, true], [0x1a4, 0x0079a2f0, 1, true],
    [0xe0, 0x00798010, 1, true], [0x38, 0x00721ef0, null, false], [0x20, 0x00723220, 1, true],
    [0x30, 0x00401680, 1, true], [0xf0, 0x00726de0, 1, true], [0x2a4, 0x00771c90, 1, true],
    [0xd0, 0x00752240, null, false], [0xe8, 0x0078c840, null, false], [0x144, 0x007a1b80, null, false]];
  const vbase = (R, o) => u32(R.m.u32(u32(R.m.u32(o + 4) + 4)) + o + 4);
  function tableLoadH(R, inst, table, stream, db, a3, check) {
    const m = R.m;
    const [size0, ctor0, inline0] = H_INSTANCES[inst];
    const sp = R.sp;
    const loc = R.alloca(8), COUNT = loc, TYPE = u32(loc + 4);
    const T = R.sp;
    const at2 = (d, f) => { R.sp = u32(T - d); try { return f(); } finally { R.sp = T; } };
    let keep = 0;
    try {
      R.call(0x00974210, stream, COUNT);
      const n = m.i32(COUNT);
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
        const t = s8(m.u8(TYPE));
        let obj = 0, viaBase = false;
        if (t === 0) {
          const s = u32(R.call(0x0071d440, 0, size0));
          obj = s === 0 ? 0 : u32(inline0 ? ctor0(R, s) : at2(4, () => R.call(ctor0, s)));
        } else if (t > 0 && t <= 12) {
          const [size, ctorAddr, arg, vb] = TYPES[t];
          const s = u32(R.call(0x0071d440, 0, size));
          obj = s === 0 ? 0 : u32(at2(arg === null ? 4 : 8, () => (arg === null ? R.call(ctorAddr, s) : R.call(ctorAddr, s, arg))));
          viaBase = vb;
        }
        if (obj !== 0) {
          const self = viaBase ? vbase(R, obj) : obj;
          at2(0x1c, () => R.vcall(self, 0xc, stream, 1, db, m.u32(table + 8), i, a3));
        }
        if (keep) R.vcall(m.u32(table), 0xc, 0, i, 1);
      }
    } finally { R.sp = sp; }
    return 1;
  }

  // -- constructors -------------------------------------------------------------
  // A person class's constructor with `top` set first fills the virtual
  // base's own parts (the most derived class does this once); the rest
  // writes vftables through the virtual-base table at +4 and the
  // displacements just below each virtual base.
  const vbw = (R, o, k, off, v) => R.m.w32(u32(vbt(R, o + 4, k) + o + off), v);
  // the PERSON part's top (a STRING_CLIENT-derived text at p, its fields)
  function personTop(R, o, vtOff, textOff, flagOff) {
    const m = R.m;
    m.w32(u32(o + textOff + 0xc), VT_STRING_CLIENT);
    m.w32(u32(o + textOff), 0x00ab545c);
    m.w32(u32(o + textOff + 0xc), 0x00ab544c);
    m.w8(u32(o + flagOff), 0);
  }
  // 00401680 VIRTUAL_PLAYER (0x30)
  function virtualNew(R, o, top) {
    const m = R.m;
    if (top) {
      m.w32(o + 4, 0x00ab5dec);
      m.w32(o + 0x28, VT_STRING_CLIENT); m.w32(o + 0x1c, 0x00ab545c); m.w32(o + 0x28, 0x00ab544c);
      m.w8(o + 0x2c, 0);
    }
    m.w32(o, 0x00ab586c);
    vbw(R, o, 4, 4, 0x00ab5674);
    vbw(R, o, 4, 0x10, 0x00ab5660);
    vbw(R, o, 4, 0, 0);
    m.w32(o, 0x00ab5c34);
    vbw(R, o, 4, 4, 0x00ab5a3c);
    vbw(R, o, 4, 0x10, 0x00ab5a28);
    vbw(R, o, 4, 0, u32(vbt(R, o + 4, 4) - 0x18));
    m.w32(o + 0x10, 0); m.w32(o + 0xc, 0); m.w16(o + 0x14, 0);
    return o;
  }
  // 00721ef0 RETIRED_PERSON (0x38): two strings at +0x1c, +0x28
  function retiredNew(R, o) {
    const m = R.m;
    m.w32(o + 0xc, VT_STRING_CLIENT);
    m.w8(o + 0x10, 0);
    m.w32(o, 0x00c0b4ac);
    m.w32(o + 0xc, 0x00c0b498);
    R.call(0x0097ac30, u32(o + 0x1c));
    R.call(0x0097ac30, u32(o + 0x28));
    return o;
  }
  // 00798010 OFFICIAL (0xe0)
  function officialNew(R, o, top) {
    const m = R.m;
    if (top) {
      m.w32(o + 4, 0x00c1d0f8);
      m.w32(o + 0xd8, VT_STRING_CLIENT); m.w32(o + 0xcc, 0x00ab545c); m.w32(o + 0xd8, 0x00ab544c);
      m.w8(o + 0xdc, 0);
    }
    R.call(0x00726270, o, 0);
    m.w32(o, 0x00c1d0f0);
    vbw(R, o, 4, 4, 0x00c1cefc);
    vbw(R, o, 4, 0x10, 0x00c1ceec);
    vbw(R, o, 4, 0, u32(vbt(R, o + 4, 4) - 0xc8));
    m.w32(o + 0xb0, 0);
    m.w16(o + 0xb4, 0); m.w16(o + 0xb6, 0); m.w16(o + 0xb8, 0);
    for (let k = 0xba; k <= 0xc3; k++) m.w8(o + k, 0);
    m.w32(o + 0xc4, 0);
    return o;
  }
  // 0076e5f0 ACTUAL_PLAYER (0x16c): PERSON and PLAYER virtual bases
  function playerNew(R, o, top) {
    const m = R.m;
    if (top) {
      m.w32(o + 4, 0x00c14284);
      m.w32(o + 0xc0, 0x00c1427c);
      m.w32(o + 0xb0, VT_STRING_CLIENT); m.w32(o + 0xa4, 0x00ab545c); m.w32(o + 0xb0, 0x00ab544c);
      m.w8(o + 0xb4, 0);
      R.call(0x00726270, u32(o + 0xbc), 0);
    }
    playerBody(R, o);
    return o;
  }
  function playerBody(R, o) {
    const m = R.m;
    m.w32(o, 0x00ab586c);
    vbw(R, o, 4, 4, 0x00ab5674);
    vbw(R, o, 4, 0x10, 0x00ab5660);
    vbw(R, o, 4, 0, 0);
    m.w32(o, 0x00c140c4);
    vbw(R, o, 4, 4, 0x00c13ecc);
    vbw(R, o, 4, 0x10, 0x00c13eb8);
    vbw(R, o, 8, 4, 0x00c13eac);
    vbw(R, o, 4, 0, u32(vbt(R, o + 4, 4) - 0xa0));
    vbw(R, o, 8, 0, u32(vbt(R, o + 4, 8) - 0xb8));
    R.call(0x007999d0, u32(o + 0x48));
    m.w32(o + 0x98, 0); m.w8(o + 0x9c, 0);
    m.w32(o + 0x94, 0x00c13e4c);
    m.w16(o + 8, 0x2710); m.w16(o + 0xa, 0x2710);
    m.w32(o + 0x18, 0xffffffff); m.w32(o + 0x8c, 0xffffffff);
    for (const k of [0xc, 0xe, 0x10, 0x12, 0x14, 0x16]) m.w16(o + k, 0);
    m.w32(o + 0x1c, 0); m.w32(o + 0x20, 0); m.w32(o + 0x24, 0);
    m.w8(o + 0x28, 0); m.w32(o + 0x2c, 0);
    m.w16(o + 0x34, 0); m.w16(o + 0x36, 0); m.w8(o + 0x38, 0);
    m.w32(o + 0x3c, 0); m.w8(o + 0x44, 0); m.w8(o + 0x84, 0);
    m.w32(o + 0x90, 0); m.w8(o + 0x85, 0); m.w32(o + 0x40, 0); m.w32(o + 0x30, 0);
  }
  // 007999d0: the player's 0x3c attribute block (two 0078c9e0 parts, a
  // third at +0x28)
  function attrNew(R, o) {
    const m = R.m;
    R.call(0x0078c9e0, u32(o + 8));
    R.call(0x0078c9e0, u32(o + 0x18));
    m.w32(o + 0x28, 0x00ab5410);
    m.w16(o + 0x2c, 0); m.w16(o + 0x30, 0); m.w16(o + 0x32, 0); m.w8(o + 0x34, 0);
    R.call(0x0078c980, u32(o + 0x18));
    m.w16(o + 0x2c, 0); m.w16(o + 0x30, 0); m.w16(o + 0x32, 0); m.w8(o + 0x34, 0);
    m.w8(o + 0x38, 0);
    m.w32(o + 4, 0);
    m.w32(o, 2);
    return o;
  }
  // 0078c9e0 / 0078c980
  function attrPartNew(R, o) {
    const m = R.m;
    m.w32(o, 0x00c1b874); m.w8(o + 0xf, 1);
    m.w32(o + 4, 0); m.w32(o + 8, 0); m.w16(o + 0xc, 0); m.w8(o + 0xe, 0);
    return o;
  }
  function attrPartClear(R, o) {
    const m = R.m;
    m.w32(o + 4, 0); m.w32(o + 8, 0); m.w16(o + 0xc, 0); m.w8(o + 0xe, 0);
  }
  // 0078ca00 the attribute part's read (vf2): its fields cleared, then 9
  // bytes from +4 (11 when +0xf is set), stopping at a failed read; al is
  // the last read's
  function attrPartRead(R, o, s) {
    const m = R.m;
    const n = m.u8(o + 0xf) !== 0 ? 11 : 9;
    attrPartClear(R, o);
    let al = 1;
    for (let k = 0; k < n; k++) { al = r8(R, s, o + 4 + k); if (!al) break; }
    return al;
  }
  // 00797860: injuries and bans (0x1c: two arrays)
  function injuriesNew(R, o) {
    const m = R.m;
    m.w32(o + 8, 0); m.w8(o + 0xc, 0); m.w32(o + 4, 0x00c1ce48);
    m.w32(o + 0x14, 0); m.w8(o + 0x18, 0); m.w32(o + 0x10, 0x00c1ce78);
    m.w32(o, 0);
    return o;
  }
  // 007a5a00: 16 bytes of 0
  function zero16(R, o) { R.m.fill(o, 16, 0); return o; }
  // 0078fc50 CONTRACT_OFFER (0x20)
  function offerNew(R, o) {
    const m = R.m;
    m.w32(o + 4, 0); m.w8(o + 9, 0);
    m.w32(o, 0x00c1b894); m.w8(o + 8, 1);
    m.w32(o + 0x14, 0xfffffff5); m.w32(o + 0x18, 0xfffffff5); m.w32(o + 0x1c, 0xfffffff5);
    m.w32(o + 0x10, 0xff676981);
    return o;
  }
  // 00764e20 CONTRACT base (0x38)
  function contractNew(R, o) {
    const m = R.m;
    m.w32(o, 0x00afbb7c);
    m.w32(o + 0x14, VT_SHORT_DATE); m.w16(o + 0x18, 0); m.w16(o + 0x1a, 0x76c);
    m.w16(o + 0x22, 0x76c); m.w32(o + 0x1c, VT_SHORT_DATE); m.w16(o + 0x20, 0);
    m.w32(o + 0x28, 0); m.w32(o + 0x2c, 0);
    m.w32(o + 8, 0); m.w8(o + 0xc, 0xff); m.w32(o + 0x10, 0);
    m.w8(o + 0x24, 0); m.w8(o + 0x25, 0xff); m.w8(o + 0x26, 0);
    m.w8(o + 0x30, 0x64); m.w8(o + 0x31, 0xff); m.w8(o + 0x35, 0xff);
    m.w8(o + 0x32, 0); m.w8(o + 0x33, 0); m.w8(o + 0x34, 0);
    return o;
  }
  // 00522ca0 FULL_CONTRACT (0x68)
  function fullContractNew(R, o) {
    const m = R.m;
    at(R, R.sp, 8, () => R.call(0x00764e20, o));
    m.w32(o, 0x00afbcbc);
    m.w32(o + 0x5c, 0); m.w8(o + 0x60, 0); m.w8(o + 0x64, 0);
    m.w32(o + 0x58, 0x00afbc8c);
    m.w8(o + 0x45, 0); m.w8(o + 0x30, 0); m.w8(o + 0x3c, 0);
    return o;
  }
  // 006bfab0 LOAN_CONTRACT (0x40)
  function loanNew(R, o) {
    const m = R.m;
    R.call(0x00764e20, o);
    m.w32(o, 0x00c01c2c);
    m.w32(o + 0x38, 0xffffffff); m.w8(o + 0x3c, 3); m.w16(o + 0x3e, 4);
    return o;
  }
  // 00767fc0: a contract of the type byte (0, 5 full; 1 loan; 2 trial;
  // others none)
  // 00767fc0 calls operator new (009740c0) for the types 0, 1, 2 and 5;
  // new's first instruction pushes its caller's esi, which 00767fc0 leaves
  // as its own caller had it. A port of a caller writes that dword at the
  // stack address the original's push uses (`at`), because a later frame
  // reads those bytes uninitialized (0078cdf0's clause local).
  function makerSavesEsi(R, t, addr, esi) {
    const k = s8(t);
    if (k === 0 || k === 1 || k === 2 || k === 5) R.m.w32(addr, esi);
  }
  function contractMake(R, t) {
    switch (s8(t)) {
      case 0: case 5: { const p = newMem(R, 0x68); return p === 0 ? 0 : u32(R.call(0x00522ca0, p)); }
      case 1: { const p = newMem(R, 0x40); return p === 0 ? 0 : u32(R.call(0x006bfab0, p)); }
      case 2: {
        const p = newMem(R, 0x38);
        if (p === 0) return 0;
        R.call(0x00764e20, p);
        R.m.w32(p, 0x00c0a524);
        return p;
      }
      default: return 0;
    }
  }
  // 00785460: a 0x2c record dated today (the global date at 00d54f9c)
  function datedPairNew(R, o) {
    const m = R.m;
    m.w32(o, VT_SHORT_DATE); m.w16(o + 4, 0); m.w16(o + 6, 0x76c);
    m.w16(o + 0xe, 0x76c); m.w32(o + 8, VT_SHORT_DATE); m.w16(o + 0xc, 0);
    m.w32(o + 0x18, 0xffffffff); m.w32(o + 0x10, 0xffffffff); m.w8(o + 0x14, 0);
    m.w32(o + 0x18, 0xffffffff); m.w8(o + 0x1c, 0); m.w32(o + 0x20, 0xffffffff); m.w8(o + 0x24, 0);
    m.w16(o + 0xe, m.u16(0x00d54f9e)); m.w16(o + 0xc, m.u16(0x00d54f9c));
    m.w16(o + 6, m.u16(0x00d54f9e)); m.w16(o + 4, m.u16(0x00d54f9c));
    m.w16(o + 0x26, 0); m.w8(o + 0x28, 0x5a);
    return o;
  }
  // 00782a40 PLAYER_BAN (0x28)
  function banNew(R, o) {
    const m = R.m;
    m.w32(o, 0x00c1766c);
    m.w32(o + 0x10, VT_SHORT_DATE); m.w16(o + 0x16, 0x76c); m.w16(o + 0x14, 0);
    m.w32(o + 0x18, 0xffffffff);
    m.w8(o + 4, 0xff); m.w8(o + 5, 0xff); m.w8(o + 6, 0xff); m.w8(o + 0xa, 0xff);
    m.w16(o + 0xc, 0xffff); m.w16(o + 0x16, 0x76c); m.w16(o + 0x14, 0);
    m.w8(o + 0x24, 0xff); m.w32(o + 0x20, 0); m.w16(o + 8, 0xffff);
    return o;
  }
  // 004c4640 SHORT_FIXTURE (0x3c)
  function shortFixtureNew(R, o) {
    const m = R.m;
    m.w32(o, 0x00af2e54);
    m.w32(o + 4, VT_SHORT_DATE); m.w16(o + 0xa, 0x76c); m.w16(o + 8, 0);
    m.w32(o + 0x14, 0x00ab534c); m.w32(o + 0x10, 0x00ae0f88); m.w32(o + 0x14, 0x00ae0f78);
    m.w32(o + 0x18, 0xffffffff);
    m.w32(o + 0x1c, 0); m.w32(o + 0x20, 0); m.w32(o + 0x24, 0); m.w32(o + 0x30, 0); m.w32(o + 0x2c, 0);
    m.w32(o + 0xc, 0xffffffff);
    return o;
  }
  // the 0x54 injury record 00797150 builds inline: a SHORT_FIXTURE at +8
  // and a short date at +0x44
  function injuryInit(R, o) {
    const m = R.m;
    m.w32(o + 8, 0x00af2e54);
    m.w32(o + 0xc, VT_SHORT_DATE); m.w16(o + 0x12, 0x76c); m.w16(o + 0x10, 0);
    m.w32(o + 0x1c, 0x00ab534c); m.w32(o + 0x18, 0x00ae0f88); m.w32(o + 0x1c, 0x00ae0f78);
    m.w32(o + 0x24, 0); m.w32(o + 0x28, 0); m.w32(o + 0x2c, 0);
    m.w32(o + 0x20, 0xffffffff);
    m.w32(o + 0x38, 0); m.w32(o + 0x34, 0);
    m.w32(o + 0x14, 0xffffffff);
    m.w32(o + 0x44, VT_SHORT_DATE); m.w16(o + 0x4a, 0x76c); m.w16(o + 0x48, 0);
    m.w8(o, 0xff); m.w32(o + 4, 0);
  }

  // -- lists and arrays ---------------------------------------------------------
  // 00726ca0 (list, &value, own): a byte-counted doubly linked list (+0
  // count, +4 head, +8 tail) gets a 0xc node; with `own` the node holds a
  // fresh 4-byte copy of *value, else value itself. Returns the node's
  // data, or 0 when a node could not be made.
  function nodeOf(R, v, own) {
    const m = R.m;
    // 00726ca0 (R.sp its entry): an exception record, a local and ebx, esi,
    // edi, then the size; both news are called at the same depth
    const mem = k => at(R, R.sp, 0x24, () => newMem(R, k));
    const n = mem(0xc);
    if (n === 0) return 0;
    m.w32(n + 8, 0); m.w32(n + 4, 0);
    if (own & 0xff) {
      const b = mem(4);
      m.w32(n, b);
      if (b !== 0) m.w32(b, m.u32(v));
    } else m.w32(n, v);
    return n;
  }
  function listPush(R, l, n) {
    const m = R.m;
    if (m.u8(l) === 0) {
      m.w32(l + 4, n);
      if (n === 0) return 0;
      m.w32(l + 8, n);
    } else {
      m.w32(u32(m.u32(l + 8) + 4), n);
      const c = m.u32(u32(m.u32(l + 8) + 4));
      if (c === 0) return 0;
      m.w32(c + 8, m.u32(l + 8));
      m.w32(l + 8, m.u32(u32(m.u32(l + 8) + 4)));
    }
    m.w8(l, (m.u8(l) + 1) & 0xff);
    return m.u32(m.u32(l + 8));
  }
  function listAddValue(R, l, v, own) {
    return listPush(R, l, nodeOf(R, v, own));
  }
  // 005d9c60 (node, offer, own): a node holding the offer, or with `own` a
  // fresh copy of it (0078fc50 and the eight fields)
  function offerNode(R, n, p, own) {
    const m = R.m;
    m.w32(n + 8, 0); m.w32(n + 4, 0);
    if (!(own & 0xff)) { m.w32(n, p); return n; }
    const q = at(R, R.sp, 0x18, () => newMem(R, 0x20));
    const c = q === 0 ? 0 : u32(at(R, R.sp, 0x14, () => R.call(0x0078fc50, q)));
    m.w32(n, c);
    if (c === 0) return n;
    m.w32(c + 4, m.u32(p + 4)); m.w8(c + 8, m.u8(p + 8)); m.w8(c + 9, m.u8(p + 9));
    for (const k of [0xc, 0x10, 0x14, 0x18, 0x1c]) m.w32(c + k, m.u32(p + k));
    return n;
  }
  // 005db8f0 (list, offer, own): the same list with offer nodes
  function offerListAdd(R, l, p, own) {
    const q = at(R, R.sp, 0x1c, () => newMem(R, 0xc));
    const n = q === 0 ? 0 : u32(at(R, R.sp, 0x20, () => R.call(0x005d9c60, q, p, own)));
    return listPush(R, l, n);
  }
  // 00522aa0: append two dwords (8-byte elements) with a byte capacity at
  // +0xc grown by 3; realloc through the import, retried while it fails
  function append8Cap3(R, a, x, y) {
    const m = R.m;
    const cap = m.u8(a + 0xc);
    if (m.u8(a + 8) === cap) {
      const c = (cap + 3) & 0xff;
      const n = u32(s8(c) * 8);
      m.w8(a + 0xc, c);
      let q = R.realloc(m.u32(a + 4), n);
      while (q === 0 && n !== 0) { R.call(0x00973fe0, NEW_HANDLER_THIS); q = R.realloc(m.u32(a + 4), n); }
      m.w32(a + 4, q);
    }
    const at = u32(m.u32(a + 4) + s8(m.u8(a + 8)) * 8);
    m.w32(at, x); m.w32(at + 4, y);
    const n = (m.u8(a + 8) + 1) & 0xff;
    m.w8(a + 8, n);
    return u32(n - 1);
  }
  // 006a4ef0: append a dword with a word capacity at +0xc grown by 1
  // (realloc through the import, retried while it fails); returns the new
  // count - 1
  function append4Cap1(R, a, v) {
    const m = R.m;
    if (m.u16(a + 8) === m.u16(a + 0xc)) {
      const c = (m.u16(a + 0xc) + 1) & 0xffff;
      const n = u32(s16(c) * 4);
      m.w16(a + 0xc, c);
      let q = R.realloc(m.u32(a + 4), n);
      while (q === 0 && n !== 0) { R.call(0x00973fe0, NEW_HANDLER_THIS); q = R.realloc(m.u32(a + 4), n); }
      m.w32(a + 4, q);
    }
    m.w32(u32(m.u32(a + 4) + s16(m.u16(a + 8)) * 4), v);
    m.w16(a + 8, (m.u16(a + 8) + 1) & 0xffff);
    return u32(s16(m.u16(a + 8)) - 1);
  }
  // 004ccad0 (vf1 of the 20-entry ring at 00af3814): the slots (0x50,
  // through 00401050) made on demand; when full the oldest slot goes
  // (vf10 on its address) and the start moves on; the item goes in after
  // the last. al is the slot index
  function ringAdd(R, o, v) {
    const m = R.m;
    if (m.u32(o + 4) === 0) m.w32(o + 4, u32(R.call(0x00401050, NEW_HANDLER_THIS, 0, 0x50)));
    if (m.u8(o + 8) === 0x14) {
      const slot = u32(m.u32(o + 4) + s8(m.u8(o + 0xc)) * 4);
      if (m.u32(slot) !== 0) R.vcall(o, 0x28, slot);
      const c = (m.u8(o + 0xc) + 1) & 0xff;
      m.w8(o + 0xc, c === 0x14 ? 0 : c);
      m.w8(o + 8, (m.u8(o + 8) - 1) & 0xff);
    }
    let k = (m.u8(o + 0xc) + m.u8(o + 8)) & 0xff;
    if (s8(k) >= 0x14) k = (k - 0x14) & 0xff;
    m.w32(u32(m.u32(o + 4) + s8(k) * 4), v);
    m.w8(o + 8, (m.u8(o + 8) + 1) & 0xff);
    return k;
  }
  // 00761720 (this, make): the relationship array at +0x80, made on
  // demand; returns it (0 when there is none)
  function relationsOf(R, o, make) {
    const m = R.m;
    if (m.u32(o + 0x80) === 0 && (make & 0xff)) {
      const p = newMem(R, 0xc);
      if (p !== 0) { m.w32(p, 0x00c124e4); m.w32(p + 4, 0); m.w8(p + 8, 0); m.w32(o + 0x80, p); return p; }
      m.w32(o + 0x80, 0);
    }
    return m.u32(o + 0x80);
  }
  // 00404730 (holder, i): element i of the array at [holder] (its vf9), 0
  // past the end
  function holderGet(R, h, i) {
    const arr = R.m.u32(h);
    if ((i | 0) < R.m.i32(arr + 8)) return u32(R.vcall(arr, 0x24, i));
    return 0;
  }

  // -- references to other records ------------------------------------------------
  // 00734f80 / 00468500 (out, stream, holder; stdcall): [out] = 0; an id
  // as an s16 index into the holder's array (-1: none; other negatives or
  // past the end: failure). A stream without its index flag (+8) goes to
  // 0072fa00 / 00466f40 (not in save 222).
  function refByIndex(R, out, s, h, other) {
    const m = R.m;
    m.w32(out, 0);
    if (m.u8(s + 8) === 0) return R.call(other, 0, out, s, h);
    const sp = R.sp;
    const t = argSlot(R, out);
    try {
      if (!r16(R, s, t)) return 0;
      const v = s16(m.u16(t));
      if (v === -1) return 1;
      if (v < -1) return 0;
      if (v >= m.i32(u32(m.u32(h) + 8))) return 0;
      m.w32(out, R.call(0x00404730, h, v));
      return 1;
    } finally { R.sp = sp; }
  }
  // 0073bbe0 (database, out, stream): [out] = 0, then 00734f80 with the
  // database's +0x18 holder, or 007383a0 for a stream without the flag
  function refRecord(R, db, out, s) {
    R.m.w32(out, 0);
    if (R.m.u8(s + 8) !== 0) return R.call(0x00734f80, db, out, s, R.m.u32(u32(db + 0x18)));
    return R.call(0x007383a0, db, out, s);
  }
  // 0073bf10 (database, out, stream): [out] = 0; a type byte (streams with
  // the flag only; 2 or no flag: 00738930), an index (-1: none), and for
  // type 1 an id checked against the indexed team (else looked up by id,
  // 0044de60)
  function refTeam(R, db, out, s) {
    const m = R.m;
    const E = frame(R, 0x10);
    const L = k => u32(E - 0x10 + k);
    const t = argSlot(R, out), v = argSlot(R, s);          // [esp+0x14], [esp+0x18]
    try {
      m.w32(out, 0);
      if (m.u8(s + 8) !== 0) {
        if (!r8(R, s, t)) return 0;
        if (m.u8(t) !== 2) {
          if (!r32(R, s, v)) return 0;
          let x = m.i32(v);
          if (x === -1) { m.w32(out, 0); return 1; }
          if (m.u8(t) === 1) {
            if (!r32(R, s, L(0xc))) return 0;
            x = m.i32(v);
            const h = m.u32(u32(db + 0x64));
            let same = false;
            if (x >= 0 && x < m.i32(u32(m.u32(h) + 8))) {
              const e = u32(R.call(0x00404730, h, x));
              same = u32(R.vcall(e, 8)) === m.u32(L(0xc));
            }
            if (!same) {
              const e = u32(R.call(0x0044de60, m.u32(u32(db + 0x64)), m.u32(L(0xc))));
              m.w32(out, e);
              return e !== 0 ? 1 : 0;
            }
            x = m.i32(v);
          }
          const h = m.u32(u32(db + 0x64));
          if (x > -1 && x < m.i32(u32(m.u32(h) + 8))) {
            m.w32(out, R.call(0x00404730, h, x));
            return 1;
          }
          m.w32(out, 0);
          return 0;
        }
      }
      return R.call(0x00738930, db, out, s);
    } finally { R.sp = E; }
  }

  // 00741360 (database, out, stream): a person reference. [out] = 0; an id
  // (-1: none) and a type byte. Type 0: the person at that index of the
  // database's +0x34 holder (when in range). Bit 4 adds an id read. Types
  // 2 and 8 read three static texts (made once, 00d54e9c / 90 / 84) and
  // for 8 a text array; type 3 and the others read three ids looked up
  // (0072f120) or kept. Unless the database's +0xac flag is set, a person
  // missing at that index is made (0071d440, 007a51f0 / 007a52e0) and
  // added (00775af0); one present gets the ids (00721ff0 and 007a5110 /
  // 007a4f10). Then [out] is the person at the index; 1 when there is one.
  // Save 222 reaches only the id -1 and type 0 paths (and the static
  // texts' first-call setup); the rest calls callees not ported here.
  function refPerson(R, db, out, s) {
    const m = R.m;
    const E = frame(R, 0x4c);                   // SEH record 0xc, locals 0x30, four registers
    const ID = u32(E - 0x38), TY = u32(E - 0x3a), FL = u32(E - 0x39), EX = u32(E - 0x34);
    const X1 = u32(E - 0x28), X2 = u32(E - 0x2c), X3 = u32(E - 0x30), OBJ = u32(E - 0x1c);
    const A = u32(E + 8), B = u32(E + 4);       // the argument slots, reused
    const GUARD = 0x00d54ea8, T1 = 0x00d54e9c, T2 = 0x00d54e90, T3 = 0x00d54e84;
    const h = () => m.u32(u32(db + 0x34));
    const lookup = (k, v) => { const r = u32(R.call(0x0072f120, m.u32(u32(db + k)), v)); return r === 0 ? 0xffffffff : m.u32(r + 8); };
    try {
      [[1, T1], [2, T2], [4, T3]].forEach(([bit, t]) => {
        if ((m.u8(GUARD) & bit) === 0) {          // test byte; or dword when unset
          m.w32(GUARD, m.u32(GUARD) | bit);
          R.call(0x0097ac30, t);
          m.u32(0x00f94ea8);                    // 00a40140 atexit: the stand-in of game-util.js
        }
      });
      m.w32(EX, 0xffffffff); m.w32(X3, 0xffffffff);
      m.w32(out, 0);
      if (!r32(R, s, ID)) { m.w32(out, 0); return 0; }
      if (!r8(R, s, TY)) return 0;
      const id = m.i32(ID);
      if (id === -1) { m.w32(out, 0); return 1; }
      if (m.u8(TY) === 0) {
        if (id > -1 && id < m.i32(u32(m.u32(h()) + 8))) m.w32(out, R.call(0x00404730, h(), id));
        return 1;
      }
      if (m.u8(TY) & 4) {
        if (!r32(R, s, EX)) return 0;
        m.w8(TY, (m.u8(TY) - 4) & 0xff);
      }
      const t = m.u8(TY);
      if (t === 2 || t === 8) {
        m.w32(OBJ + 4, 0); m.w8(OBJ + 8, 0); m.w8(OBJ + 0xc, 0); m.w32(OBJ, 0x00c0be84);
        let ok = (R.vcall(T1, 8, s) & 0xff) && (R.vcall(T2, 8, s) & 0xff) && (R.vcall(T3, 8, s) & 0xff);
        if (ok && t === 8) ok = R.call(0x0079c600, OBJ, s) & 0xff;
        if (!ok) { R.call(0x007259d0, OBJ); return 0; }
        if (m.u8(u32(db + 0xac)) === 0) {
          const r = u32(R.call(0x00404730, h(), m.u32(ID)));
          m.w32(out, r);
          if (r !== 0) {
            R.call(0x007a4f10, u32(R.call(0x00721ff0, r, T1, T2, T3, OBJ)));
            m.w32(u32(m.u32(out) + 4), m.u32(EX));
          } else {
            const q = u32(R.call(0x0071d440, 0, 0x34));
            const p = q === 0 ? 0 : u32(R.call(0x007a52e0, q, m.u32(ID), T1, T2, T3, OBJ));
            m.w32(p + 4, m.u32(EX));
            R.call(0x00775af0, h(), u32(R.call(0x007ce5c0, p, m.u32(ID), 1)));
          }
        }
        R.call(0x007259d0, OBJ);
      } else {
        if (t === 3) {
          m.w32(B, 0xffffffff);
          if (!r32(R, s, A) || !r32(R, s, u32(E - 0x24)) || !r8(R, s, FL)) return 0;
          if (m.u8(FL) !== 0 && !r32(R, s, B)) return 0;
          const x1 = lookup(0x3c, m.u32(A));
          m.w32(X1, x1);
          m.w32(X2, lookup(0x40, m.u32(u32(E - 0x24))));
          m.w32(X3, lookup(0x44, m.u32(B)));
        } else {
          if (!r32(R, s, X1) || !r32(R, s, X2) || !r8(R, s, FL)) return 0;
          if (m.u8(FL) !== 0 && !r32(R, s, X3)) return 0;
        }
        if (m.u8(u32(db + 0xac)) === 0) {
          const r = u32(R.call(0x00404730, h(), m.u32(ID)));
          m.w32(out, r);
          if (r !== 0) {
            R.call(0x007a5110, u32(R.call(0x00721ff0, r, m.u32(X1), m.u32(X2), m.u32(X3))));
            m.w32(u32(m.u32(out) + 4), m.u32(EX));
          } else {
            const q = u32(R.call(0x0071d440, 0, 0x34));
            const p = q === 0 ? 0 : u32(R.call(0x007a51f0, q, m.u32(ID), m.u32(X1), m.u32(X2), m.u32(X3)));
            m.w32(p + 4, m.u32(EX));
            R.call(0x00775af0, h(), p, m.u32(ID), 1);
          }
        }
      }
      const r = u32(R.call(0x00404730, h(), m.u32(ID)));
      m.w32(out, r);
      return r !== 0 ? 1 : 0;
    } finally { R.sp = E; }
  }

  // -- reads: the person parts ---------------------------------------------------
  // 00723340 PERSON vf3: u8 +0x10, the record header, the database's
  // person array (+0x34) gets it at i; +8 = i; 1
  function personRead(R, o, s, _a2, db, a4, i, a6) {
    const m = R.m;
    r8(R, s, o + 0x10);
    R.call(0x0071d0b0, o, s, 0, db, a4, i, a6);
    R.vcall(m.u32(m.u32(u32(db + 0x34))), 0xc, o, i, 1);
    if (o !== 0) m.w32(o + 8, i);
    return 1;
  }
  // the PERSON part of a part at p whose virtual-base table is at p + d
  const personOf = (R, p, d) => u32(vbt(R, p + d, 4) + p + d);
  // 00799af0 (this, ...): with a2, the PERSON read of this's virtual base
  // (table at this - 8); 1
  function viaPersonRead(R, o, s, a2, db, a4, i, a6) {
    if (a2 & 0xff) R.call(0x00723340, personOf(R, o, -8), s, 0, db, a4, i, a6);
    return 1;
  }
  // a thunk of a virtual base's vf3: this minus the displacement stored
  // just below it, then the class's read
  const thunk = target => (R, c, ...a) => R.call(target, u32(c - R.m.u32(u32(c - 4))), ...a);

  // 0072a010 VIRTUAL_PLAYER read (this = object + 0x1c): u8 -0x14, u32
  // -0x10 (0 at a failure); with a2, 00799af0 and the PERSON read
  function virtualRead(R, o, s, a2, db, a4, i, a6) {
    if (!r8(R, s, o - 0x14)) return 0;
    if (!r32(R, s, o - 0x10)) return 0;
    if (a2 & 0xff) {
      const E = R.sp;
      at(R, E, 0x2c, () => R.call(0x00799af0, u32(o - 0x10), s, 0, db, a4, i, a6));
      at(R, E, 0x2c, () => R.call(0x00723340, personOf(R, o, -0x18), s, 0, db, a4, i, a6));
    }
    return 1;
  }
  // 00796e30 RETIRED_PERSON read: with a6 two strings and u8 +0x34; with
  // a2 the PERSON read; 1
  function retiredRead(R, o, s, a2, db, a4, i, a6) {
    if (a6 & 0xff) {
      R.vcall(u32(o + 0x1c), 8, s);
      R.vcall(u32(o + 0x28), 8, s);
      r8(R, s, o + 0x34);
    }
    if (a2 & 0xff) at(R, R.sp, 0x28, () => R.call(0x00723340, o, s, 0, db, a4, i, a6));
    return 1;
  }
  // 0078ff00 ACTUAL_NON_PLAYER read (this = object + 0x34 + d): with a6
  // five u16, a u8 and a u32; with a2 00799af0, the shared person read
  // 00761770 and the PERSON read; 1
  function nonPlayerRead(R, o, s, a2, db, a4, i, a6) {
    if (a6 & 0xff) {
      for (const k of [0x30, 0x2e, 0x2c, 0x2a, 0x28]) r16(R, s, o - k);
      r8(R, s, o - 0x26);
      r32(R, s, o - 8);
    }
    if (a2 & 0xff) {
      const E = R.sp;
      at(R, E, 0x2c, () => R.call(0x00799af0, u32(o - 0x2c), s, 0, db, a4, i, a6));
      at(R, E, 0x2c, () => R.call(0x00761770, u32(vbt(R, o - 0x34, 8) + o + 0x80), s, 0, db, a4, i, a6));
      at(R, E, 0x2c, () => R.call(0x00723340, personOf(R, o, -0x34), s, 0, db, a4, i, a6));
    }
    return 1;
  }

  // 00761770: the part players and non-players share (contracts, offers,
  // relationships, ...); 0 at a failed checked read
  function commonRead(R, o, s, a2, db, a4, i, a6) {
    const m = R.m;
    const E = frame(R, 0x38);
    const L = k => u32(E - 0x38 + k);
    const cnt = argSlot(R, s);                  // [esp+0x3c]
    try {
      if (a6 & 0xff) {
        if (!r32(R, s, o - 0xac) || !r32(R, s, o - 0xa8) || !r32(R, s, o - 0xa4)) return 0;
        if (!(R.vcall(u32(o - 0xa0), 0x10, s) & 0xff)) return 0;
        if (!r32(R, s, o - 0x94) || !r8(R, s, o - 0x90) || !r8(R, s, o - 0x8e)) return 0;
        if (dbv(R, db) >= 0x74) {
          if (!r8(R, s, o - 0x8f) || !r8(R, s, o - 0x8d)) return 0;
        } else { m.w8(o - 0x8f, 0); m.w8(o - 0x8d, 0); }
        if (!r32(R, s, o - 0x8c) || !r8(R, s, o - 0x88)) return 0;
        if (!(R.vcall(u32(o - 0x84), 0x10, s) & 0xff)) return 0;
        if (!r32(R, s, o - 0x7c) || !r8(R, s, o - 0x78)) return 0;
        if (!(R.vcall(u32(o - 0x74), 0x10, s) & 0xff)) return 0;
        if (dbv(R, db) >= 0x4d) { if (!r8(R, s, o - 0x3c)) return 0; } else m.w8(o - 0x3c, 0xa);
        if (!r32(R, s, o - 0x38)) return 0;
        if (dbv(R, db) >= 0x4a) { if (!r32(R, s, o - 0x98)) return 0; } else m.w32(o - 0x98, 0xffffffff);
        r8(R, s, L(0x12));
        for (let k = 0; s8(k) < s8(m.u8(L(0x12))); k = (k + 1) & 0xff) {
          r32(R, s, L(0x18));
          R.call(0x00726ca0, u32(o - 0x30), L(0x18), 1);
        }
        if (!r32(R, s, o - 0x50)) return 0;
        if (dbv(R, db) < 0x6e) {
          m.w32(L(0x1c), 0xffffffff);
          if (!r32(R, s, L(0x1c))) return 0;
        }
        if (dbv(R, db) >= 0x3a) { if (!r32(R, s, o - 0x1c)) return 0; }
        if (!r8(R, s, cnt)) return 0;
        for (let k = 0; s8(k) < s8(m.u8(cnt)); k = (k + 1) & 0xff) {
          if (!r8(R, s, L(0x20))) return 0;
          // 00767fc0 runs at E - 0x40; when it makes a contract, operator
          // new (009740c0, entered at E - 0x48) saves this function's esi,
          // the stream, with its first push at E - 0x4c. Those stack bytes
          // are where the contract read (entered at E - 0x44) keeps its
          // 8-byte clause local: 0078cdf0 writes only byte 0 and +4 of it,
          // so bytes 1..3 of each clause are the stream pointer's.
          const p = u32(at(R, E, 0x40, () => R.call(0x00767fc0, 0, m.u32(L(0x20)))));
          if (p === 0) continue;
          makerSavesEsi(R, m.u32(L(0x20)), u32(E - 0x4c), s);
          if (!(at(R, E, 0x44, () => R.vcall(p, 4, s, db)) & 0xff)) return 0;
          let drop;
          if (m.u8(p + 0xc) === 0 && !(R.call(0x00722910, 0, m.u8(o - 0x78), 1) & 0xff)) drop = true;
          else drop = m.u8(p + 0xc) === 1 && !(R.call(0x00722910, 0, m.u8(o - 0x88), 0) & 0xff);
          if (drop) R.vcall(p, 0, 1);
          else R.vcall(u32(o - 0x6c), 4, p);
        }
        if (!r8(R, s, cnt)) return 0;
        for (let k = 0; s8(k) < s8(m.u8(cnt)); k = (k + 1) & 0xff) {
          const q = newMem(R, 0x20);
          const p = q === 0 ? 0 : u32(R.call(0x0078fc50, q));
          if (!(R.vcall(p, 0, s, db) & 0xff)) return 0;
          R.call(0x005db8f0, u32(o - 0x60), p, 0);
        }
        if (!r8(R, s, L(0x13))) return 0;
        if (m.u8(L(0x13)) !== 0) {
          if (u32(R.call(0x00761720, u32(o - 0xb4), 1)) !== 0) {
            if (!(R.call(0x0079a660, m.u32(u32(o - 0x34)), s) & 0xff)) return 0;
          }
        } else m.w32(o - 0x34, 0);
        if (dbv(R, db) >= 0x1d) {
          r16(R, s, L(0x14));
          for (let k = 0; s16(k) < s16(m.u16(L(0x14))); k = (k + 1) & 0xffff) {
            r32(R, s, L(0x24));
            R.vcall(u32(o - 0x4c), 4, m.u32(L(0x24)));
          }
        }
        if (dbv(R, db) >= 0x78) R.call(0x0079c600, u32(o - 0x18), s);
        if (m.u16(o - 0x9a) < 0x76c) m.w16(o - 0x9a, (m.u16(u32(db + 0xd6)) - 0x1e) & 0xffff);
      } else m.w32(o - 0x34, 0);
      if (a2 & 0xff) {
        if (!(at(R, E, 0x54, () => R.call(0x00723340, personOf(R, o, -0xb0), s, 0, db, a4, i, a6)) & 0xff)) return 0;
      }
      return 1;
    } finally { R.sp = E; }
  }
  // 00722910 (byte, flag; cdecl): the byte with bit 0 cleared is one of
  // 4, 6, 8, 10, 0x18 -> 0 when flag; one of 2, 0xc, 0x10, 0x12, 0x14,
  // 0x1a, 0x1c -> 1 when not flag; otherwise the other answer
  function roleOk(b, flag) {
    const v = b & 0xfe;
    if (flag & 0xff) return [4, 6, 0xa, 8, 0x18].includes(v) ? 0 : 1;
    return [0x10, 0x12, 0x14, 0x1a, 2, 0x1c, 0xc].includes(v) ? 1 : 0;
  }
  // 0079a660 (relationships, stream): a byte count of 8-byte records
  // (00787900) appended through vf1; 1
  function relationsRead(R, o, s) {
    const m = R.m;
    const E = frame(R, 0x14);
    const cnt = argSlot(R, s);
    try {
      const rec = u32(E - 8);
      m.w8(rec + 3, 0); m.w8(rec + 2, 0); m.w32(rec + 4, 0); m.w8(rec + 1, 0); m.w8(rec, 0xff);
      r8(R, s, cnt);
      for (let k = 0; s8(k) < s8(m.u8(cnt)); k = (k + 1) & 0xff) {
        at(R, E, 0x1c, () => R.call(0x00787900, rec, s));
        R.vcall(o, 4, m.u32(rec), m.u32(rec + 4));
      }
      return 1;
    } finally { R.sp = E; }
  }

  // 0076df50 ACTUAL_PLAYER read (this = object + 0xa4): with a6 the
  // player's fields, bookings, injuries and bans, form, ...; with a2
  // 00799af0, the shared part 00761770 and the PERSON read; 0 at a failed
  // checked read
  function playerRead(R, o, s, a2, db, a4, i, a6) {
    const m = R.m;
    const E = frame(R, 0x28);
    const L = k => u32(E - 0x28 + k);
    const b = argSlot(R, s);                    // [esp+0x2c]
    try {
      if (a6 & 0xff) {
        const seq = [[r16, 0x96], [r16, 0x94], [r16, 0x92], [r16, 0x90], [r16, 0x8e], [r32, 0x14], [r32, 0x8c],
          [r32, 0x88], [r8, 0x7c], [r8, 0x20], [r16, 0x9a], [r16, 0x98], [r16, 0x9c]];
        for (const [f, k] of seq) if (!f(R, s, o - k)) return 0;
        if (!r8(R, s, u32(vbt(R, o - 0xa0, 8) + o - 0xc))) return 0;
        if (!r16(R, s, o - 0x70) || !r16(R, s, o - 0x6e) || !r8(R, s, o - 0x6c)) return 0;
        if (dbv(R, db) >= 0x3c) {
          if (!r8(R, s, o - 0x7b) || !r16(R, s, o - 0x1e) || !r16(R, s, o - 0x1c)) return 0;
        }
        if (dbv(R, db) >= 0x2c && !r8(R, s, o - 0x1f)) return 0;
        if (dbv(R, db) >= 0x30 && !r32(R, s, o - 0x84)) return 0;
        if (dbv(R, db) > 0x52) {
          if (!r8(R, s, b)) return 0;
          if (m.u8(b) !== 0) {
            const q = newMem(R, 0x10);
            const p = q === 0 ? 0 : u32(R.call(0x007a5a00, q));
            m.w32(o - 0x64, p);
            if (p === 0) return 0;
            if (!(R.call(0x007a5a20, p, s, db) & 0xff)) return 0;
          }
        }
        if (dbv(R, db) >= 0x65 && !r32(R, s, o - 0x18)) return 0;
        if (!r8(R, s, b)) return 0;
        if (m.u8(b) !== 0) {
          const q = newMem(R, 0x1c);
          const p = q === 0 ? 0 : u32(R.call(0x00797860, q));
          m.w32(o - 0x78, p);
          if (!(at(R, E, 0x34, () => R.call(0x00797150, p, s, db)) & 0xff)) return 0;
        }
        m.w8(L(0x12), 0);
        if (!r8(R, s, L(0x12))) return 0;
        for (let k = 0; s8(k) < s8(m.u8(L(0x12))); k = (k + 1) & 0xff) {
          if (!r8(R, s, L(0x14))) return 0;
          const v = m.u32(L(0x14));
          if ((v & 0xff) === 0xff) continue;
          const p = u32(R.call(0x007a5b40, 0, v));
          if (!(R.vcall(p, 4, s, db) & 0xff)) return 0;
          R.vcall(u32(o - 0x10), 4, p);
        }
        if (!(R.call(0x00799330, u32(o - 0x5c), s, db) & 0xff)) return 0;
        if (!r8(R, s, o - 0x60)) return 0;
        if (dbv(R, db) <= 0x2a) m.w8(o - 0x60, 0);
        if (dbv(R, db) >= 0x7a) {
          if (!r8(R, s, L(0x13))) return 0;
          if (m.u8(L(0x13)) !== 0) {
            const p = newMem(R, 0xc);
            if (p !== 0) { m.w32(p + 4, 0); m.w8(p + 8, 0); m.w32(p, 0x00c13e7c); }
            m.w32(o - 0x74, p);
            if (p !== 0 && !(R.call(0x00782620, p, s) & 0xff)) return 0;
          }
        }
      }
      if (a2 & 0xff) {
        at(R, E, 0x44, () => R.call(0x00799af0, u32(o - 0x98), s, 0, db, a4, i, a6));
        at(R, E, 0x44, () => R.call(0x00761770, u32(vbt(R, o - 0xa0, 8) + o + 0x14), s, 0, db, a4, i, a6));
        at(R, E, 0x44, () => R.call(0x00723340, personOf(R, o, -0xa0), s, 0, db, a4, i, a6));
      }
      return 1;
    } finally { R.sp = E; }
  }

  // -- reads: contracts ----------------------------------------------------------
  const bswap = v => u32(((v & 0xff) << 24) | ((v & 0xff00) << 8) | ((v >>> 8) & 0xff00) | (v >>> 24));
  // 00974330: 8 bytes (vf6), byte-reversed as a whole unless the stream's
  // order (+4) is 1; al is the read's
  function read64Swap(R, s, p) {
    const m = R.m;
    const ok = R.vcall(s, 0x18, u32(p), 8) & 0xff;
    if (m.u32(s + 4) !== 1) {
      const lo = m.u32(p), hi = m.u32(p + 4);
      m.w32(p, bswap(hi)); m.w32(p + 4, bswap(lo));
    }
    return ok;
  }
  // 00762480 CONTRACT vf1 (this, stream, database): the common contract
  // fields; 0 at a failed read (and, before version 0x46, when the stored
  // type is not this class's, vf7)
  function contractRead(R, o, s, db) {
    const m = R.m;
    const E = frame(R, 0x18);
    const L = k => u32(E - 0x18 + k);
    const t = argSlot(R, s);
    try {
      if (dbv(R, db) < 0x46) {
        if (!r8(R, s, t)) return 0;
        if (m.u8(t) !== (R.vcall(o, 0x1c) & 0xff)) return 0;
      }
      if (!r8(R, s, o + 0xc) || !r32(R, s, o + 8) || !r32(R, s, o + 0x10)) return 0;
      if (!(R.vcall(u32(o + 0x1c), 0x10, s) & 0xff)) return 0;
      if (!r8(R, s, o + 0x25) || !r8(R, s, o + 0x26)) return 0;
      if (!(R.call(0x00974330, s, u32(o + 0x28)) & 0xff)) return 0;
      if (dbv(R, db) >= 0x82 && !(R.vcall(u32(o + 0x14), 0x10, s) & 0xff)) return 0;
      if (dbv(R, db) < 0x2e) {
        if (!r16(R, s, L(0xc))) return 0;
        m.w8(o + 0x30, m.u8(L(0xc)));
      } else if (!r8(R, s, o + 0x30)) return 0;
      if (!r8(R, s, o + 0x35) || !r8(R, s, o + 0x24) || !r8(R, s, o + 0x31)) return 0;
      if (dbv(R, db) < 0x5f) {
        m.w32(L(0x10), 0); m.w32(L(0x14), 0);
        if (!(R.call(0x00974330, s, L(0x10)) & 0xff)) return 0;
        if (!(R.call(0x00974330, s, L(0x10)) & 0xff)) return 0;
      }
      m.w8(o + 0x34, 0);
      if (dbv(R, db) >= 0x5f && !r8(R, s, o + 0x34)) return 0;
      if (dbv(R, db) < 0x32 && m.u8(o + 0x31) === 0) m.w8(o + 0x31, 0xff);
      m.w8(o + 0x33, 0); m.w8(o + 0x32, 0);
      if (dbv(R, db) >= 0x87) {
        if (!r8(R, s, o + 0x33) || !r8(R, s, o + 0x32)) return 0;
      }
      return 1;
    } finally { R.sp = E; }
  }
  // 00764790 (clause, stream): u8 +0, u32 +4; before version 0x67 a type
  // above 3 is one less; 1
  function clauseRead(R, o, s) {
    const m = R.m;
    r8(R, s, o);
    r32(R, s, o + 4);
    if (gver(R) < 0x67 && s8(m.u8(o)) > 3) m.w8(o, (m.u8(o) - 1) & 0xff);
    return 1;
  }
  // 0078cdf0 FULL_CONTRACT vf1 (this, stream, database): its fields, the
  // clauses (+0x58: two dwords each from an 8-byte local whose bytes 1..3
  // the clause read does not write), the flags +0x3c, then the CONTRACT
  // read; 0 at a failure
  function fullContractRead(R, o, s, db) {
    const m = R.m;
    const E = frame(R, 0x10);
    const cnt = argSlot(R, s);                  // [esp+0x14]
    const dbs = argSlot(R, db);                 // [esp+0x1c]: the database argument's slot
    const rec = u32(E - 8);
    try {
      if (!r8(R, s, o + 0x3a) || !r8(R, s, o + 0x3b) || !r16(R, s, o + 0x38)) return 0;
      for (const k of [0x48, 0x4c, 0x50, 0x54]) if (!r32(R, s, o + k)) return 0;
      if (!r8(R, s, cnt) || !r32(R, s, o + 0x40) || !r8(R, s, o + 0x44) || !r8(R, s, o + 0x45)) return 0;
      for (let k = 0; s8(k) < s8(m.u8(cnt)); k = (k + 1) & 0xff) {
        if (!(at(R, E, 0x1c, () => R.call(0x00764790, rec, s)) & 0xff)) return 0;
        R.vcall(u32(o + 0x58), 4, m.u32(rec), m.u32(rec + 4));
      }
      if (dbv(R, db) >= 0x79) {
        if (!r8(R, s, o + 0x3c)) return 0;
      } else {
        m.w8(o + 0x3c, 0);
        m.w8(dbs, 0);
        if (dbv(R, db) >= 0x75 && !r8(R, s, dbs)) return 0;
        R.call(0x00523810, o, m.u32(dbs));
      }
      return (R.call(0x00762480, o, s, db) & 0xff) !== 0 ? 1 : 0;
    } finally { R.sp = E; }
  }
  // 00523810 (this, on): bit 0 of +0x3c
  function setFlag0(R, o, on) {
    const v = R.m.u8(o + 0x3c);
    R.m.w8(o + 0x3c, (on & 0xff) ? v | 1 : v & 0xfe);
  }
  // 0079bc60 LOAN_CONTRACT vf1: u32 +0x38, u8 +0x3c, u16 +0x3e (0 at a
  // failure), then the CONTRACT read (its answer not used); 1
  function loanRead(R, o, s, db) {
    if (!r32(R, s, o + 0x38) || !r8(R, s, o + 0x3c) || !r16(R, s, o + 0x3e)) return 0;
    R.call(0x00762480, o, s, db);
    return 1;
  }
  // 0078fca0 CONTRACT_OFFER vf0 (this, stream, database): a contract
  // type, u8 +8, u8 +9 (version >= 0x35), u32 +0xc, then the contract of
  // that type at +4 and its read; 1
  function offerRead(R, o, s, db) {
    const m = R.m;
    const sp = R.sp;
    const t = argSlot(R, s);
    try {
      r8(R, s, t);
      r8(R, s, o + 8);
      if (dbv(R, db) >= 0x35) r8(R, s, o + 9);
      r32(R, s, o + 0xc);
      // the original runs 00767fc0 at entry - 0x14 and the contract read at
      // entry - 0x18; operator new under 00767fc0 saves esi (this offer) at
      // entry - 0x20, the clause local's place (see commonRead)
      const E = sp;
      const p = u32(at(R, E, 0x14, () => R.call(0x00767fc0, 0, m.u32(t))));
      makerSavesEsi(R, m.u32(t), u32(E - 0x20), o);
      m.w32(o + 4, p);
      if (p !== 0) at(R, E, 0x18, () => R.vcall(p, 4, s, db));
      return 1;
    } finally { R.sp = sp; }
  }

  // -- reads: injuries, bans, fixtures, form ------------------------------------------
  // 00797150 (this, stream, database): injuries (0x54 records, 00772070,
  // into the array at +4), bans (PLAYER_BAN 00782a40 / 00782a90, array
  // +0x10) and an optional 0x2c record at +0; reads not checked; 1
  function injuriesRead(R, o, s, db) {
    const m = R.m;
    const E = frame(R, 0x24);
    const L = k => u32(E - 0x24 + k);
    try {
      m.w8(L(0xf), 0);                          // the third flag
      m.w8(L(0xd), 0);
      r8(R, s, L(0xd));
      for (let k = 0; s8(k) < s8(m.u8(L(0xd))); k = (k + 1) & 0xff) {
        const p = newMem(R, 0x54);
        if (p !== 0) injuryInit(R, p);
        R.call(0x00772070, p, s, db);
        if (p !== 0) m.w8(p, R.vcall(u32(o + 4), 4, p) & 0xff);
      }
      r8(R, s, L(0xd));
      for (let k = 0; s8(k) < s8(m.u8(L(0xd))); k = (k + 1) & 0xff) {
        const q = newMem(R, 0x28);
        const p = q === 0 ? 0 : u32(R.call(0x00782a40, q));
        R.call(0x00782a90, p, s, db);
        R.vcall(u32(o + 0x10), 4, p);
      }
      r8(R, s, L(0xf));
      if (m.u8(L(0xf)) !== 0) {
        const q = newMem(R, 0x2c);
        const p = q === 0 ? 0 : u32(R.call(0x00785460, q));
        m.w32(o, p);
        R.call(0x00785320, p, s, db);
      }
      return 1;
    } finally { R.sp = E; }
  }
  // 00772070 (injury, stream, database): u32 +4, the SHORT_FIXTURE at +8
  // (vf2), a short date +0x44, u16 +0x4c, u16 +0x4e, u8 +0x50, u8 +0x51
  // (global version >= 0x7b); 1
  function injuryRead(R, o, s) {
    r32(R, s, o + 4);
    R.vcall(u32(o + 8), 8, s);
    R.vcall(u32(o + 0x44), 0x10, s);
    r16(R, s, o + 0x4c);
    r16(R, s, o + 0x4e);
    r8(R, s, o + 0x50);
    if (gver(R) >= 0x7b) r8(R, s, o + 0x51);
    return 1;
  }
  // 007834b0 SHORT_FIXTURE vf2 (this, stream): a date, a record reference
  // (its id at +0xc, -1 for none), the fixture name (+0x14 vf2), u8 +0x28,
  // two team references, u8 +0x34, u8 +0x35, u32 +0x38; 1
  function shortFixtureRead(R, o, s) {
    const m = R.m;
    const sp = R.sp;
    const out = argSlot(R, s);
    try {
      R.vcall(u32(o + 4), 0x10, s);
      R.call(0x0073bbe0, 0x00d54ec8, out, s);
      const r = m.u32(out);
      m.w32(o + 0xc, r === 0 ? 0xffffffff : m.u32(r + 8));
      R.vcall(u32(o + 0x14), 8, s);
      r8(R, s, o + 0x28);
      R.call(0x0073bf10, 0x00d54ec8, u32(o + 0x2c), s);
      R.call(0x0073bf10, 0x00d54ec8, u32(o + 0x30), s);
      r8(R, s, o + 0x34);
      r8(R, s, o + 0x35);
      r32(R, s, o + 0x38);
      return 1;
    } finally { R.sp = sp; }
  }
  // 00775650 FIXTURE_NAME vf2 (this = the part at +4): a flags byte; bit
  // 0 a record reference (its id at +4, -1 for none), bits 1..3 three
  // references into the database's +0x60 holder at +8, +0xc, +0x10; 1
  function fixtureNameRead(R, o, s) {
    const m = R.m;
    const E = frame(R, 0x10);
    const L = k => u32(E - 0x10 + k);
    const f = argSlot(R, s);
    try {
      m.w32(L(0xc), 0);
      r8(R, s, f);
      if (m.u8(f) & 1) R.call(0x0073bbe0, 0x00d54ec8, L(0xc), s); else m.w32(L(0xc), 0);
      const ref = (bit, off) => {
        if (m.u8(f) & bit) R.call(0x00468500, 0x00d54ec8, u32(o + off), s, m.u32(0x00d54f28));
        else m.w32(o + off, 0);
      };
      ref(2, 8); ref(4, 0xc); ref(8, 0x10);
      const r = m.u32(L(0xc));
      m.w32(o + 4, r === 0 ? 0xffffffff : m.u32(r + 8));
      return 1;
    } finally { R.sp = E; }
  }
  // 00782a90 PLAYER_BAN read (this, stream, database): its fields, a date,
  // a fixture reference pair 00782930, u8 +0x24 and an optional
  // SHORT_FIXTURE (+0x20); 0 at a failure
  function banRead(R, o, s, db) {
    const m = R.m;
    const sp = R.sp;
    const b = argSlot(R, s);
    try {
      if (!r8(R, s, o + 4) || !r8(R, s, o + 5) || !r8(R, s, o + 6) || !r16(R, s, o + 8) || !r8(R, s, o + 0xa) ||
        !r16(R, s, o + 0xc)) return 0;
      if (!(R.vcall(u32(o + 0x10), 0x10, s) & 0xff)) return 0;
      if (!(R.call(0x00782930, u32(o + 0x18), s, db) & 0xff)) return 0;
      if (!r8(R, s, o + 0x24) || !r8(R, s, b)) return 0;
      if (m.u8(b) !== 0) {
        const q = newMem(R, 0x3c);
        const p = q === 0 ? 0 : u32(R.call(0x004c4640, q));
        m.w32(o + 0x20, p);
        if (p === 0) return 0;
        R.call(0x00783750, p, s, db);
      }
      return 1;
    } finally { R.sp = sp; }
  }
  // 00782930 (this, stream): u8 +4, then u32 +0; 0 at a failure
  function byteThenId(R, o, s) {
    if (!r8(R, s, o + 4)) return 0;
    return r32(R, s, o) ? 1 : 0;
  }
  // 00783750 SHORT_FIXTURE detail read (this, stream, database): a date,
  // u32 +0xc, four u32 (00775020 at +0x10), u8 +0x28, u32 +0x2c, u32
  // +0x30, u8 +0x34, u8 +0x35, u32 +0x38; 0 at a failure
  function fixtureDetailRead(R, o, s, db) {
    if (!(R.vcall(u32(o + 4), 0x10, s) & 0xff)) return 0;
    if (!r32(R, s, o + 0xc)) return 0;
    if (!(R.call(0x00775020, u32(o + 0x10), s, db) & 0xff)) return 0;
    if (!r8(R, s, o + 0x28) || !r32(R, s, o + 0x2c) || !r32(R, s, o + 0x30) || !r8(R, s, o + 0x34) ||
      !r8(R, s, o + 0x35)) return 0;
    return r32(R, s, o + 0x38) ? 1 : 0;
  }
  // 00775020: four u32 at +8..+0x14; 0 at a failure
  function fourIds(R, o, s) {
    for (const k of [8, 0xc, 0x10]) if (!r32(R, s, o + k)) return 0;
    return r32(R, s, o + 0x14) ? 1 : 0;
  }
  // 00785320 (this, stream, database): two dates, three (u32, u8) pairs,
  // u16 +0x26 and u8 +0x28 (version >= 0x45; else a u16 read and dropped,
  // 7 and 0x5a); 1
  function datedPairRead(R, o, s, db) {
    const m = R.m;
    R.vcall(o, 0x10, s);
    R.vcall(u32(o + 8), 0x10, s);
    r32(R, s, o + 0x10); r8(R, s, o + 0x14);
    r32(R, s, o + 0x18); r8(R, s, o + 0x1c);
    r32(R, s, o + 0x20); r8(R, s, o + 0x24);
    if (dbv(R, db) >= 0x45) {
      r16(R, s, o + 0x26);
      r8(R, s, o + 0x28);
    } else {
      const sp = R.sp;
      const t = argSlot(R, s);
      try { r16(R, s, t); } finally { R.sp = sp; }
      m.w16(o + 0x26, 7); m.w8(o + 0x28, 0x5a);
    }
    return 1;
  }
  // 00782620 (form array, stream): a byte count of 0x14 PLAYER_TEAM_FORM
  // records (00782470) appended through vf1; 0 at a failure
  function formRead(R, o, s) {
    const m = R.m;
    const E = frame(R, 0xc);
    const cnt = u32(E - 1);
    const k8 = argSlot(R, s);                   // the counter, in the stream argument's slot
    try {
      if (!r8(R, s, cnt)) return 0;
      m.w8(k8, 0);
      for (; s8(m.u8(k8)) < s8(m.u8(cnt)); m.w8(k8, (m.u8(k8) + 1) & 0xff)) {
        const p = newMem(R, 0x14);
        if (p === 0) continue;
        m.w32(p + 4, 0); m.w8(p + 8, 0); m.w8(p + 0xc, 0); m.w32(p, 0x00af3814);
        if (!(R.call(0x00782470, p, s) & 0xff)) return 0;
        R.vcall(o, 4, p);
      }
      return 1;
    } finally { R.sp = E; }
  }
  // 00782470 PLAYER_TEAM_FORM read (this, stream): a team reference at
  // +0x10, then a byte count of 0x14 match records (00782360) appended
  // through this's vf1; 0 at a failure
  function teamFormRead(R, o, s) {
    const m = R.m;
    const E = frame(R, 0xc);
    const cnt = u32(E - 1);
    const k8 = argSlot(R, s);
    try {
      if (!(R.call(0x0073bf10, 0x00d54ec8, u32(o + 0x10), s) & 0xff)) return 0;
      if (!r8(R, s, cnt)) return 0;
      m.w8(k8, 0);
      for (; s8(m.u8(k8)) < s8(m.u8(cnt)); m.w8(k8, (m.u8(k8) + 1) & 0xff)) {
        const p = newMem(R, 0x14);
        if (p === 0) continue;
        m.w32(p, VT_SHORT_DATE); m.w16(p + 6, 0x76c); m.w16(p + 4, 0); m.w32(p + 0x10, 0); m.w8(p + 0xc, 0);
        if (!(R.call(0x00782360, p, s) & 0xff)) return 0;
        R.vcall(o, 4, p);
      }
      return 1;
    } finally { R.sp = E; }
  }
  // 00782360 (match record, stream): a date, a team reference +8, u8
  // +0xc, an optional 0x1e block of ratings (+0x10, 00782090); 0 at a
  // failure
  function formMatchRead(R, o, s) {
    const m = R.m;
    const sp = R.sp;
    const b = argSlot(R, s);
    try {
      if (!(R.vcall(o, 0x10, s) & 0xff)) return 0;
      if (!(R.call(0x0073bf10, 0x00d54ec8, u32(o + 8), s) & 0xff)) return 0;
      if (!r8(R, s, o + 0xc) || !r8(R, s, b)) return 0;
      if (m.u8(b) !== 0) {
        const p = newMem(R, 0x1e);
        m.w32(o + 0x10, p);
        if (p !== 0 && !(R.call(0x00782090, p, s) & 0xff)) return 0;
      }
      return 1;
    } finally { R.sp = sp; }
  }
  // 00782090: u16 +0, then 27 bytes +2..+0x1c; 0 at a failure
  function ratingsRead(R, o, s) {
    if (!r16(R, s, o)) return 0;
    for (let k = 2; k < 0x1c; k++) if (!r8(R, s, o + k)) return 0;
    return r8(R, s, o + 0x1c) ? 1 : 0;
  }

  // -- reads: bookings, attributes --------------------------------------------------------
  // 007a5b40 (type; cdecl): a booking-count object of the type byte 0..4
  function bookingMake(R, t) {
    const m = R.m;
    switch (s8(t)) {
      case 0: { const p = newMem(R, 8); if (p === 0) return 0; m.w32(p, 0x00c1eb84); m.w8(p + 4, 0); m.w8(p + 6, 0); m.w8(p + 5, 0); return p; }
      case 1: case 2: {
        const p = newMem(R, 0xc);
        if (p === 0) return 0;
        m.w32(p, s8(t) === 1 ? 0x00c1eb9c : 0x00c1ebb4);
        m.w16(p + 8, 0); m.w8(p + 4, 0); m.w8(p + 6, 0); m.w8(p + 5, 0);
        return p;
      }
      case 3: {
        const p = newMem(R, 0x10);
        if (p === 0) return 0;
        m.w8(p + 4, 0); m.w8(p + 6, 0); m.w8(p + 5, 0); m.w32(p, 0x00c1ebe4);
        m.w8(p + 0xc, 0); m.w8(p + 0xb, 0); m.w8(p + 0xa, 0); m.w16(p + 8, 0);
        return p;
      }
      case 4: {
        const p = newMem(R, 0xc);
        if (p === 0) return 0;
        m.w32(p, 0x00c1ebcc); m.w8(p + 8, 0); m.w8(p + 4, 0); m.w8(p + 6, 0); m.w8(p + 5, 0);
        return p;
      }
      default: return 0;
    }
  }
  // 007a5c20 PLAYER_BOOKING_COUNT vf1: three bytes +4..+6; 0 at a failure
  function bookingRead(R, o, s) {
    if (!r8(R, s, o + 4) || !r8(R, s, o + 5)) return 0;
    return r8(R, s, o + 6) ? 1 : 0;
  }
  // 007a5a20 (this, stream): eight u16; 0 at a failure
  function eightU16(R, o, s) {
    for (let k = 0; k < 8; k++) if (!r16(R, s, o + 2 * k)) return 0;
    return 1;
  }
  // 00799330 (attributes, stream, database): +0x17 = version > 0x30; the
  // two parts at +8 / +0x18 (vf2; +0x18 from version 0x54), 00799250 at
  // +0x28, u8 +0x38, then +0 and +4 by version; 0 at a failure
  function attrRead(R, o, s, db) {
    const m = R.m;
    const sp = R.sp;
    const dbs = argSlot(R, db);
    try {
      m.w8(o + 0x17, dbv(R, db) > 0x30 ? 1 : 0);
      if (!(R.vcall(u32(o + 8), 8, s) & 0xff)) return 0;
      if (dbv(R, db) > 0x53 && !(R.vcall(u32(o + 0x18), 8, s) & 0xff)) return 0;
      if (!(R.call(0x00799250, u32(o + 0x28), s, db) & 0xff)) return 0;
      if (!r8(R, s, o + 0x38)) return 0;
      const v = dbv(R, db);
      if (v <= 0x30) return 1;
      if (v < 0x61) {
        if (!r8(R, s, dbs)) return 0;
        m.w32(o, s8(m.u8(dbs)));
      } else if (!r32t(R, s, o)) return 0;
      return r32t(R, s, o + 4) ? 1 : 0;
    } finally { R.sp = sp; }
  }
  // 00799250 (this, stream, database): before version 0x51 one byte read
  // and dropped; else a u16 +4 (global version > 0x53) or two u32 read and
  // dropped, then u16 +8, u16 +0xa; 0 at a failure
  function attrTailRead(R, o, s, db) {
    const sp = R.sp;
    const t = argSlot(R, s);
    try {
      if (dbv(R, db) < 0x51) return r8(R, s, t) ? 1 : 0;
      if (gver(R) > 0x53) r16(R, s, o + 4);
      else if (!r32t(R, s, t) || !r32t(R, s, t)) return 0;
      if (!r16(R, s, o + 8)) return 0;
      return r16(R, s, o + 0xa) ? 1 : 0;
    } finally { R.sp = sp; }
  }

  // -- the other person types --------------------------------------------------------
  // 00799fc0 ACTUAL_PLAYER_AND_NON_PLAYER read (this = object + 0x38 +
  // 0x...; the parts at this - 0x38, - 4, - 0xd0, - 0x30): with a2 the
  // parts' reads with their own a2 0 (answers not used); then from version
  // 0x8f two bytes at this - 8, - 7 (0 at a failure); else 1
  function bothRead(R, o, s, a2, db, a4, i, a6) {
    const m = R.m;
    const E = R.sp;
    if (a2 & 0xff) {
      const c = (t, f) => at(R, E, 0x2c, () => R.call(f, u32(t), s, 0, db, a4, i, a6));
      c(o - 0x38, 0x0076df50);
      c(o - 4, 0x0078ff00);
      c(o - 0xd0, 0x00799af0);
      c(o - 0x30, 0x00799af0);
      c(vbt(R, o - 0xd8, 8) + o - 0x24, 0x00761770);
      c(vbt(R, o - 0xd8, 4) + o - 0xd8, 0x00723340);
    }
    if (db !== 0 && dbv(R, db) >= 0x8f) {
      if (!r8(R, s, o - 8) || !r8(R, s, o - 7)) return 0;
    }
    return 1;
  }
  // 0079a2f0 ACTUAL_PLAYER_AND_NON_PLAYER (0x1a4): the player part at 0,
  // the non-player part at +0xa0
  function bothNew(R, o, top) {
    const m = R.m;
    if (top) {
      m.w32(o + 4, 0x00c1d650); m.w32(o + 0xa4, 0x00c1d644); m.w32(o + 0xf8, 0x00c1d63c);
      m.w32(o + 0xe8, VT_STRING_CLIENT); m.w32(o + 0xdc, 0x00ab545c); m.w32(o + 0xe8, 0x00ab544c);
      m.w8(o + 0xec, 0);
      R.call(0x00726270, u32(o + 0xf4), 0);
    }
    R.call(0x0076e5f0, o, 0);
    R.call(0x00791550, u32(o + 0xa0), 0);
    m.w32(o, 0x00c1d484); m.w32(o + 0xa0, 0x00c1d3ac);
    vbw(R, o, 4, 4, 0x00c1d1b4);
    vbw(R, o, 4, 0x10, 0x00c1d1a0);
    vbw(R, o, 8, 4, 0x00c1d194);
    vbw(R, o, 4, 0, u32(vbt(R, o + 4, 4) - 0xd8));
    vbw(R, o, 8, 0, u32(vbt(R, o + 4, 8) - 0xf0));
    m.w8(o + 0xd4, 0); m.w8(o + 0xd5, 0);
    return o;
  }
  // 00797ab0 OFFICIAL read (this = object + 0xc8 + ...): with a6 its
  // fields (four more from version 0x63), 0 at a failure; with a2 the
  // shared part and the PERSON read (answers not used); 1
  function officialRead(R, o, s, a2, db, a4, i, a6) {
    if (a6 & 0xff) {
      if (!r32(R, s, o - 0x1c)) return 0;
      for (const k of [0x18, 0x16, 0x14]) if (!r16(R, s, o - k)) return 0;
      for (let k = 0x12; k >= 0xc; k--) if (!r8(R, s, o - k)) return 0;
      if (dbv(R, db) >= 0x63) {
        if (!r8(R, s, o - 0xb) || !r8(R, s, o - 0xa) || !r8(R, s, o - 9) || !r32(R, s, o - 8)) return 0;
      }
    }
    if (a2 & 0xff) {
      const E = R.sp;
      at(R, E, 0x2c, () => R.call(0x00761770, u32(o - 0x18), s, 0, db, a4, i, a6));
      at(R, E, 0x2c, () => R.call(0x00723340, u32(vbt(R, o - 0xc8, 4) + o - 0xc8), s, 0, db, a4, i, a6));
    }
    return 1;
  }

  // 00771c90 HUMAN_NON_PLAYER (0x2a4): the non-player part at 0 and the
  // human manager's own fields
  function humanNew(R, o, top) {
    const m = R.m;
    if (top) {
      m.w32(o + 4, 0x00c1489c); m.w32(o + 0x1f8, 0x00c14894);
      m.w32(o + 0x1e8, VT_STRING_CLIENT); m.w32(o + 0x1dc, 0x00ab545c); m.w32(o + 0x1e8, 0x00ab544c);
      m.w8(o + 0x1ec, 0);
      R.call(0x00726270, u32(o + 0x1f4), 0);
    }
    R.call(0x00791550, o, 0);
    m.w32(o, 0x00c147c4);
    vbw(R, o, 4, 4, 0x00c145cc);
    vbw(R, o, 4, 0x10, 0x00c145bc);
    vbw(R, o, 8, 4, 0x00c145b0);
    vbw(R, o, 4, 0, u32(vbt(R, o + 4, 4) - 0x1d8));
    vbw(R, o, 8, 0, u32(vbt(R, o + 4, 8) - 0x1f0));
    m.w32(o + 0x3c, 0); m.w16(o + 0x40, 0); m.w16(o + 0x44, 0); m.w32(o + 0x38, 0x00c144c0);
    m.w32(o + 0x54, 0); m.w16(o + 0x58, 0); m.w16(o + 0x5c, 0); m.w32(o + 0x50, 0x00bee134);
    m.w32(o + 0x64, 0); m.w16(o + 0x68, 0); m.w16(o + 0x6c, 0); m.w32(o + 0x60, 0x00bee134);
    m.w32(o + 0x74, 0); m.w8(o + 0x78, 0); m.w8(o + 0x7c, 0); m.w32(o + 0x70, 0x00c144f0);
    m.w32(o + 0x84, 0); m.w8(o + 0x88, 0); m.w8(o + 0x8c, 0); m.w32(o + 0x80, 0x00c14520);
    m.w32(o + 0x94, 0); m.w8(o + 0x98, 0); m.w32(o + 0x90, 0x00c14404);
    m.w8(o + 0x9c, 0);
    m.w32(o + 0xb8, VT_SHORT_DATE); m.w16(o + 0xbe, 0x76c); m.w16(o + 0xbc, 0);
    R.call(0x0097ac30, u32(o + 0xc8));
    R.call(0x0076eed0, u32(o + 0xd8));
    R.call(0x0076eed0, u32(o + 0x100));
    R.call(0x0076ee40, u32(o + 0x13c));
    R.call(0x0078fec0, u32(o + 0x50));
    const p = newMem(R, 0x10);
    if (p !== 0) { m.w32(p + 4, 0); m.w32(p + 8, 0); m.w32(p + 0xc, 0); m.w32(p, 0x00c14580); }
    m.w32(o + 0x48, p);
    m.w16(o + 0x34, 0); m.w8(o + 0x4c, 0);
    m.w16(o + 0xc, 0x32); m.w16(o + 0xe, 0x50); m.w16(o + 0x10, 0xc8); m.w8(o + 0x12, 3);
    m.w32(o + 0xd4, 0xffffffff);
    m.w16(o + 0xa, 0x9c4); m.w16(o + 8, 0x9c4);
    const id = m.u32(0x00d54f70);
    m.w32(0x00d54f70, u32(id + 1));
    m.w32(u32(vbt(R, o + 4, 4) + o + 8), id);
    for (const k of [0xa2, 0xa3, 0xa5, 0xa4, 0xa7, 0xc5]) m.w8(o + k, 0);
    m.w16(o + 0xb4, 0); m.w8(o + 0xc4, 0); m.w8(o + 0xa6, 0); m.w8(o + 0xa8, 0); m.w32(o + 0xac, 0);
    m.w16(o + 0xa0, 0xfffe); m.w8(o + 0x14b, 0xa); m.w32(o + 0xc0, 0xffffffff); m.w8(o + 0x128, 2);
    m.w8(o + 0x149, 0);
    m.w32(o + 0x130, m.u32(0x00d23210)); m.w32(o + 0x134, m.u32(0x00d23214));
    m.w32(o + 0x14c, 0); m.w8(o + 0x138, 1); m.w32(o + 0x144, 0x4e554c4c);
    m.w8(o + 0x148, 1); m.w8(o + 0x14a, 1); m.w32(o + 0x150, 3);
    return o;
  }
  // 0076eed0: two 0x28 option blocks' defaults
  function optionsInit(R, o) {
    const m = R.m;
    for (const k of [4, 5, 0x10, 0x11, 0x1c, 0x1d]) m.w8(o + k, 1);
    for (const k of [0xc, 0xd, 0x18, 0x19, 0x24, 0x25]) m.w8(o + k, 0);
    m.w32(o + 8, 0xffffffff); m.w32(o + 0x14, 0xffffffff); m.w32(o + 0x20, 0xffffffff);
    m.w8(o + 4, 0);
    m.w8(o + 0xc, 1); m.w8(o + 0x11, 1); m.w8(o + 0x1c, 1); m.w8(o + 0x1d, 1);
    for (const k of [5, 0xd, 0x10, 0x18, 0x19, 0x24, 0x25, 0, 1]) m.w8(o + k, 0);
    return o;
  }
  // 0076ee40: -1 and a fresh timer (00998fb0: kind 2, period 1000 ms)
  function timerHolderNew(R, o) {
    const q = newMem(R, 0x10);
    const p = q === 0 ? 0 : u32(R.call(0x00998fb0, q, 2, 0x3e8));
    R.m.w32(o + 4, p);
    R.m.w32(o, 0xffffffff);
    return o;
  }
  function timerNew(R, o, kind, period) {
    const m = R.m;
    m.w32(o, kind); m.w32(o + 8, period); m.w8(o + 0xc, 0);
    m.w32(o + 4, u32(R.call(0x00994c90, 0) + m.u32(o + 8)));
    m.w8(o + 0xc, 0);
    return o;
  }
  // 0078fec0 (this = a part at +0x50 of its object): clears fields below
  // this, then 0075eba0 on the virtual base
  function nonPlayerClear(R, o) {
    const m = R.m;
    m.w32(o - 0x20, 0);
    for (const k of [0x48, 0x46, 0x44, 0x42, 0x40]) m.w16(o - k, 0);
    for (const k of [0x3c, 0x38, 0x34, 0x30, 0x2c, 0x28]) m.w32(o - k, 0);
    return R.call(0x0075eba0, u32(vbt(R, o - 0x4c, 8) + o - 0x4c));
  }
  // 0076ee20 (this, item): the list at +0x48 gets the item (vf1), -1
  // without a list
  function humanListAdd(R, o, it) {
    const l = R.m.u32(o + 0x48);
    return l === 0 ? 0xffffffff : R.vcall(l, 4, it);
  }
  // 0076e920: u32 +0, u16 +4; 1, 0 at a failure
  function idAndU16(R, o, s) {
    if (!r32(R, s, o)) return 0;
    return r16(R, s, o + 4) ? 1 : 0;
  }
  // 0076e9e0: two bytes, then three 0xc entries (0076e960); 0 at a failure
  function optionsRead(R, o, s) {
    if (!r8(R, s, o) || !r8(R, s, o + 1)) return 0;
    for (let k = 0; k < 3; k++) if (!(R.call(0x0076e960, u32(o + 4 + 0xc * k), s) & 0xff)) return 0;
    return 1;
  }
  // 0076e960: four bytes, then a person reference (00741360; its record's
  // id at +4, -1 for none); the reference goes through the stream
  // argument's slot
  function optionRead(R, o, s) {
    const m = R.m;
    if (!r8(R, s, o) || !r8(R, s, o + 1) || !r8(R, s, o + 8) || !r8(R, s, o + 9)) return 0;
    const sp = R.sp;
    const out = argSlot(R, s);
    try {
      if (!(R.call(0x00741360, 0x00d54ec8, out, s) & 0xff)) return 0;
      const r = m.u32(out);
      m.w32(o + 4, r === 0 ? 0xffffffff : m.u32(r + 8));
      return 1;
    } finally { R.sp = sp; }
  }
  // 0099be80 (stream; cdecl): two tagged u32 keys, the registered object
  // of those keys (0099be20), its read (vf2); 0 at a failure
  function keyedRead(R, s) {
    const E = frame(R, 0xc);
    try {
      const a = u32(E - 4), b = u32(E - 8);
      if (!r32t(R, s, a) || !r32t(R, s, b)) return 0;
      const q = u32(at(R, E, 0x18, () => R.call(0x0099be20, 0, R.m.u32(a), R.m.u32(b))));
      if (q !== 0) R.vcall(q, 8, s);
      return q;
    } finally { R.sp = E; }
  }
  // 0099be20 (k1, k2; cdecl): the registry 00eef484's entry with those
  // keys at +4, +8 makes the object (its vf0 with the same arguments); 0
  function keyedMake(R, k1, k2) {
    const m = R.m;
    let reg = m.u32(0x00eef484);
    if (reg === 0) return 0;
    const n = s16(m.u16(reg + 8));
    for (let k = 0; k < n; k++) {
      reg = m.u32(0x00eef484);
      const e = u32(R.vcall(reg, 0x24, k));
      if (e !== 0 && m.u32(e + 4) === u32(k1) && m.u32(e + 8) === u32(k2)) return R.vcall(e, 0, k1, k2);
    }
    return 0;
  }
  // 0079c600 (array, stream): a byte count of 0x10 records (a text 0097ac30
  // read through vf2 and a u32 at +0xc) appended through vf1; 0 at a
  // failure
  function textsRead(R, o, s) {
    const m = R.m;
    const E = frame(R, 0x18);
    const cnt = u32(E - 0x11);                  // [esp+0xb] at the read
    const k8 = argSlot(R, s);                   // the counter, in the stream argument's slot
    try {
      if (!r8(R, s, cnt)) return 0;
      m.w8(k8, 0);
      for (; s8(m.u8(k8)) < s8(m.u8(cnt)); m.w8(k8, (m.u8(k8) + 1) & 0xff)) {
        const q = newMem(R, 0x10);
        const p = q === 0 ? 0 : u32(R.call(0x0097ac30, q));
        if (p === 0) continue;
        if (!(R.vcall(p, 8, s) & 0xff)) return 0;
        if (!r32(R, s, p + 0xc)) return 0;
        R.vcall(o, 4, p);
      }
      return 1;
    } finally { R.sp = E; }
  }
  // 00771570 HUMAN_NON_PLAYER read (this = object + 0x1dc): with a6 the
  // human manager's fields by version, 0 at a failure; with a2 the
  // non-player part, 00799af0, the shared part and the PERSON read, 0 when
  // one fails
  function humanRead(R, o, s, a2, db, a4, i, a6) {
    const m = R.m;
    const E = frame(R, 0x28);                   // SEH record 0xc, locals 0xc, four registers
    const date = u32(E - 0x14);
    const n8 = u32(E - 0x15);
    const scr = argSlot(R, s);                  // [esp+0x2c]: the stream argument's slot
    const v = () => dbv(R, db);
    try {
      if (a6 & 0xff) {
        m.w32(date, VT_SHORT_DATE); m.w16(date + 6, 0x76c); m.w16(date + 4, 0);
        m.w32(E - 4, 0);
        if (!r16(R, s, o - 0x13c) || !r8(R, s, o - 0x13a) || !r16(R, s, o - 0x128)) return 0;
        if (v() < 0x24 && !r8(R, s, scr)) return 0;
        if (!r16(R, s, o - 0x1a8)) return 0;
        if (v() >= 0x8a && !(R.vcall(u32(o - 0x124), 0x10, s) & 0xff)) return 0;
        if (!r32(R, s, o - 0x11c) || !r8(R, s, o - 0x118)) return 0;
        if (v() >= 0x3d && !(R.vcall(u32(o - 0x114), 8, s) & 0xff)) return 0;
        if (m.u16(u32(m.u32(u32(o - 0x110)) + 4)) !== 0) m.w16(o - 0x13c, 0xfffe);
        if (v() >= 0x4b) {
          if (!(R.call(0x0076e9e0, u32(o - 0x104), s) & 0xff)) return 0;
          if (!(R.call(0x0076e9e0, u32(o - 0xdc), s) & 0xff)) return 0;
        }
        if (v() >= 0x4f) {
          if (!r8(R, s, o - 0xb4)) return 0;
          if (!(R.call(0x009742f0, s, u32(o - 0xac)) & 0xff)) return 0;
        }
        if (v() >= 0x80 && !r8(R, s, o - 0xa4)) return 0;
        if (v() < 0x3a) for (let k = 0; k < 14; k++) if (!r8(R, s, scr)) return 0;
        if (v() >= 0x27) {
          if (!r8(R, s, n8)) return 0;
          m.w8(scr, 0);
          for (; s8(m.u8(scr)) < s8(m.u8(n8)); m.w8(scr, (m.u8(scr) + 1) & 0xff)) {
            const p = newMem(R, 0xc);
            if (p === 0) return 0;
            m.w32(p, 0x00adb880); m.w32(p + 4, 0xffffffff); m.w32(p + 8, 0xffffffff);
            if (!(R.vcall(p, 8, s) & 0xff)) return 0;
            R.call(0x00975c40, date, m.u32(p + 4));
            if (R.call(0x00461390, date, 0x00d54f98) & 0xff) R.vcall(p, 0, 1);
            else R.vcall(u32(o - 0x15c), 4, p);
          }
        }
        if (v() >= 0x3f) {
          for (let k = 0; k < 0x10; k++) if (!(R.call(0x0076e920, u32(o - 0x88 + 8 * k), s) & 0xff)) return 0;
        }
        if (v() >= 0x48) {
          if (v() >= 0x6a) {
            if (!r32(R, s, scr)) return 0;
            for (let k = 0; k < m.i32(scr); k++) {
              const q = u32(R.call(0x0099be80, 0, s));
              if (q !== 0 && q !== 0x10) R.call(0x0076ee20, u32(o - 0x1dc), u32(q - 0x10));
            }
          } else {
            if (m.u32(u32(o - 0x194)) !== 0) {
              const q = newMem(R, 0x18);
              const p = q === 0 ? 0 : u32(R.call(0x0049be40, q, 0x6e666c74));
              R.vcall(u32(p + 0x10), 8, s);
              R.vcall(m.u32(u32(o - 0x194)), 4, p);
            }
            if (v() >= 0x4c && !r32(R, s, scr)) return 0;
          }
        }
        m.w8(o - 0x136, 1);
        if (v() >= 0x5e && !r8(R, s, o - 0x136)) return 0;
        m.w32(o - 0x98, 0x4e554c4c); m.w8(o - 0x94, 1); m.w8(o - 0x93, 0); m.w8(o - 0x92, 1);
        if (v() >= 0x72 && !r32t(R, s, o - 0x98)) return 0;
        if (v() >= 0x7f) {
          if (!r8(R, s, o - 0x94) || !r8(R, s, o - 0x93) || !r8(R, s, o - 0x92)) return 0;
        }
        m.w32(o - 0x90, 0); m.w32(o - 0x8c, 3);
        if (v() >= 0x85) {
          if (!r32t(R, s, o - 0x90) || !r32t(R, s, o - 0x8c)) return 0;
        }
        if (v() >= 0x77) {
          m.w8(scr, 0);
          if (!r8(R, s, scr)) return 0;
          for (let k = 0; s8(k) < s8(m.u8(scr)); k = (k + 1) & 0xff) {
            const q = newMem(R, 0x28);
            if (q === 0) return 0;
            const p = u32(R.call(0x004b4510, q));
            if (p === 0) return 0;
            if (!(R.vcall(p, 8, s) & 0xff)) return 0;
            R.vcall(u32(o - 0x14c), 4, p);
          }
        }
        if (v() >= 0x84 && !r8(R, s, o - 0x91)) return 0;
        m.w32(E - 4, 0xffffffff); m.w32(date, VT_SHORT_DATE);
      }
      if (a2 & 0xff) {
        const c = (t, f) => at(R, E, 0x44, () => R.call(f, u32(t), s, 0, db, a4, i, a6)) & 0xff;
        if (!c(o - 0x1a4, 0x0078ff00)) return 0;
        if (!c(o - 0x1d0, 0x00799af0)) return 0;
        if (!c(vbt(R, o - 0x1d8, 8) + o - 0x124, 0x00761770)) return 0;
        if (!c(vbt(R, o - 0x1d8, 4) + o - 0x1d8, 0x00723340)) return 0;
      }
      return 1;
    } finally { R.sp = E; }
  }

  // -- person types 6 and 8 (not in save 222; their constructors are in the
  // template's switch, ported for the targeted cases) ----------------------------
  // 00723220 type 6 (0x20): the PERSON part at +0xc (with `top` its text and
  // flag first), vftables and the displacement d - 8 through the
  // virtual-base table at +4
  function type6New(R, o, top) {
    const m = R.m;
    if (top & 0xff) {
      m.w32(o + 4, 0x00c0b9e4); personTop(R, o, 0, 0xc, 0x1c);
    }
    m.w32(o, 0x00c0b3c4);
    vbw(R, o, 4, 4, 0x00c0b1cc);
    vbw(R, o, 4, 0x10, 0x00c0b1bc);
    vbw(R, o, 4, 0, 0);
    m.w32(o, 0x00c0b914);
    vbw(R, o, 4, 4, 0x00c0b71c);
    vbw(R, o, 4, 0x10, 0x00c0b708);
    const d = vbt(R, o + 4, 4);
    m.w32(u32(d + o), u32(d - 8));
    return o;
  }
  // 0079c470 type 6 read (this = object + 0xc): with a2, 00799af0 and the
  // PERSON read (their answers not used); 1
  function type6Read(R, o, s, a2, db, a4, i, a6) {
    if (a2 & 0xff) {
      R.call(0x00799af0, o, s, 0, db, a4, i, a6);
      R.call(0x00723340, u32(vbt(R, o - 8, 4) + o - 8), s, 0, db, a4, i, a6);
    }
    return 1;
  }
  // 00726de0 type 8 (0xf0): with `top` the PERSON part (+0xd0) and the
  // NON_PLAYING part (+0xe8) first; the non-player body 00726270 at 0;
  // vftables, the two displacements, and a SHORT_DATE at +0xbc
  function type8New(R, o, top) {
    const m = R.m;
    if (top & 0xff) {
      m.w32(o + 4, 0x00c0c4a0); m.w32(o + 0xec, 0x00c0c498);
      personTop(R, o, 0, 0xd0, 0xe0);
      m.w32(o + 0xe8, 0x00ab586c);
      const e = k => u32(vbt(R, o + 0xec, 4) + o + k);
      m.w32(e(0xec), 0x00ab5674);
      m.w32(e(0xf8), 0x00ab5660);
      m.w32(e(0xe8), 0);
    }
    R.call(0x00726270, o, 0);
    m.w32(o, 0x00c0c490);
    vbw(R, o, 4, 4, 0x00c0c29c);
    vbw(R, o, 4, 0x10, 0x00c0c288);
    vbw(R, o, 8, 4, 0x00c0c0cc);
    let d = vbt(R, o + 4, 4);
    m.w32(u32(d + o), u32(d - 0xcc));
    d = vbt(R, o + 4, 8);
    m.w32(u32(d + o), u32(d - 0xe4));
    m.w16(o + 0xc0, 0); m.w32(o + 0xbc, VT_SHORT_DATE); m.w16(o + 0xc2, 0x76c);
    return o;
  }
  // 0079c8a0 type 8 read (this = object + 0xd0): with a2, 00799af0 on the
  // second virtual base, the shared part 00761770 at -0x1c and the PERSON
  // read (answers not used); 1
  function type8Read(R, o, s, a2, db, a4, i, a6) {
    if (a2 & 0xff) {
      R.call(0x00799af0, u32(vbt(R, o - 0xcc, 8) + o - 0xc0), s, 0, db, a4, i, a6);
      R.call(0x00761770, u32(o - 0x1c), s, 0, db, a4, i, a6);
      R.call(0x00723340, u32(vbt(R, o - 0xcc, 4) + o - 0xcc), s, 0, db, a4, i, a6);
    }
    return 1;
  }

  // -- the keyed objects of the 0099be20 registry (filters of the human
  // manager, read through 0099be80) ----------------------------------------------
  // A factory (the registry entry's vf0, called with the two keys) makes
  // the object; the lists hand back their part at +0x10 (whose vf2 is the
  // read), the filters themselves.
  const factory = (size, ctor, part) => R => {
    const q = newMem(R, size);
    if (q === 0) return 0;
    const p = u32(R.call(ctor, q));
    if (part === 0) return p;
    return p === 0 ? 0 : u32(p + part);
  };
  // 0044aa40 TEAM_FILTER_LIST (0x20) / 0044ad30 NEWS_FILTER_LIST (0x1c):
  // an empty array at +0 (+4 data, +8 count, +0xc capacity), the list part
  // at +0x10 with its tag at +0x14
  function teamFilterListNew(R, o) {
    const m = R.m;
    m.w32(o + 4, 0); m.w32(o + 8, 0); m.w32(o + 0xc, 0);
    m.w32(o + 0x10, 0x00ae1f7c); m.w32(o + 0x14, 0x74666c73);
    m.w32(o, 0x00ae1f4c); m.w32(o + 0x10, 0x00ae1f20);
    m.w32(o + 0x1c, 0);
    return o;
  }
  function newsFilterListNew(R, o) {
    const m = R.m;
    m.w32(o + 4, 0); m.w32(o + 8, 0); m.w32(o + 0xc, 0);
    m.w32(o + 0x10, 0x00ae1f7c); m.w32(o + 0x14, 0x6e6c7374);
    m.w32(o, 0x00ae20e8); m.w32(o + 0x10, 0x00ae20bc);
    m.w32(o + 0x18, 0xffffffff);
    return o;
  }
  // 0044ac90 (W1-Z3) TRAINING_FILTER_LIST and 0044abf0 HOF_FILTER_LIST
  // (0x18 each): the same without a field after the tag; their factories
  // 0044ac30 and 0044ab90. Not run in save 222 (the lists are empty in
  // 2003 saves).
  function shortFilterListNew(R, o, tag, vt, vtPart) {
    const m = R.m;
    m.w32(o + 4, 0); m.w32(o + 8, 0); m.w32(o + 0xc, 0);
    m.w32(o + 0x10, 0x00ae1f7c); m.w32(o + 0x14, tag);
    m.w32(o, vt); m.w32(o + 0x10, vtPart);
    return o;
  }
  // 0044aab0 / 009b3300 (this, v): append a dword; when full the capacity
  // grows by 10 (0044aab0 through 00457030 without clearing, 009b3300 with
  // the realloc retry inline); the new element's index
  function appendGrow10(R, o, v, viaResize) {
    const m = R.m;
    const c = m.u32(o + 0xc);
    if (m.u32(o + 8) === c) {
      const n = u32(c + 10);
      m.w32(o + 0xc, n);
      if (viaResize) R.call(0x00457030, o, n, 0);
      else {
        const p = m.u32(o + 4), sz = u32(n * 4);
        let q = R.realloc(p, sz);
        while (q === 0 && sz !== 0) { R.call(0x00973fe0, NEW_HANDLER_THIS); q = R.realloc(p, sz); }
        m.w32(o + 4, q);
      }
    }
    m.w32(u32(m.u32(o + 4) + m.u32(o + 8) * 4), v);
    const k = u32(m.u32(o + 8) + 1);
    m.w32(o + 8, k);
    return u32(k - 1);
  }
  // 00457030 (this, n, clear): data resized to n dwords (realloc retried
  // through the new-handler); with `clear` the dwords from the count to n
  // zeroed (rep stosd of n - count dwords; skipped when that is 0)
  function resize4(R, o, n, clear) {
    const m = R.m;
    const p = m.u32(o + 4), sz = u32(n * 4);
    let q = R.realloc(p, sz);
    while (q === 0 && sz !== 0) { R.call(0x00973fe0, NEW_HANDLER_THIS); q = R.realloc(p, sz); }
    m.w32(o + 4, q);
    if (clear & 0xff) {
      const c = m.u32(o + 8), k = u32(n - c);
      if (k !== 0) m.fill(u32(q + c * 4), u32(k * 4), 0);
    }
  }
  // 009b0b60 FILTER_LIST read (this = the part at +0x10, stream): a u32
  // count (read into the stream argument's slot), then that many keyed
  // objects (0099be80) appended to the array at this - 0x10 (vf1); 0 at a
  // failed count
  function filterListRead(R, o, s) {
    const m = R.m;
    const sp = R.sp;
    const cnt = argSlot(R, s);
    try {
      if (!r32(R, s, cnt)) return 0;
      for (let k = 0; k < m.i32(cnt); k++) {
        const q = u32(R.call(0x0099be80, 0, s));
        if (q !== 0) R.vcall(u32(o - 0x10), 4, q);
      }
      return 1;
    } finally { R.sp = sp; }
  }
  // 004f4e00 TEAM_FILTER_LIST read: the list, then two team references
  // (0073bf10) at +8, +0xc
  function teamFilterListRead(R, o, s) {
    if (!(R.call(0x009b0b60, o, s) & 0xff)) return 0;
    if (!(R.call(0x0073bf10, 0x00d54ec8, u32(o + 8), s) & 0xff)) return 0;
    return (R.call(0x0073bf10, 0x00d54ec8, u32(o + 0xc), s) & 0xff) ? 1 : 0;
  }
  // 0044ada0 NEWS_FILTER_LIST read: the list, then u32 +8
  function newsFilterListRead(R, o, s) {
    if (!(R.call(0x009b0b60, o, s) & 0xff)) return 0;
    return r32(R, s, o + 8) ? 1 : 0;
  }
  // 009b1130 FILTER (base, 0x28): two texts at +4, +0x10, u8 +0x1c,
  // u32 +0x20, and a fresh rule array at +0x24 (0 when new fails)
  function filterNew(R, o) {
    const m = R.m;
    m.w32(o, 0x00c4a354);
    R.call(0x0097ac30, u32(o + 4));
    R.call(0x0097ac30, u32(o + 0x10));
    m.w8(o + 0x1c, 0); m.w32(o + 0x20, 0);
    const q = newMem(R, 0x10);
    if (q !== 0) { m.w32(q + 4, 0); m.w32(q + 8, 0); m.w32(q + 0xc, 0); m.w32(q, 0x00c4a460); }
    m.w32(o + 0x24, q);
    return o;
  }
  // 006e10f0 NEWS_FILTER, 006e1f80 SQUAD_FILTER (+0x20 = 1)
  function newsFilterNew(R, o) { R.call(0x009b1130, o); R.m.w32(o, 0x00c0336c); return o; }
  function squadFilterNew(R, o) { R.call(0x009b1130, o); R.m.w32(o, 0x00c0355c); R.m.w32(o + 0x20, 1); return o; }
  // 009b0a70 FILTER read (vf2): the two texts (vf2), u8 +0x1c, the rule
  // array emptied (vf6 1, 1), a u32 count (in the stream argument's slot),
  // then per rule a tagged key (in the frame's one local), the rule made by
  // the filter's vf17, its read (vf2) and its append to the array (vf1).
  // The rule is used without a null check, as in the original.
  function filterRead(R, o, s) {
    const m = R.m;
    const E = frame(R, 0x14);
    const key = u32(E - 4);
    const cnt = argSlot(R, s);
    try {
      if (!(R.vcall(u32(o + 4), 8, s) & 0xff)) return 0;
      if (!(R.vcall(u32(o + 0x10), 8, s) & 0xff)) return 0;
      if (!r8(R, s, o + 0x1c)) return 0;
      R.vcall(m.u32(o + 0x24), 0x18, 1, 1);
      if (!r32(R, s, cnt)) return 0;
      for (let k = 0; k < m.i32(cnt); k++) {
        if (!r32t(R, s, key)) return 0;
        const rule = u32(R.vcall(o, 0x44, m.u32(key)));
        if (!(R.vcall(rule, 8, s) & 0xff)) return 0;
        R.vcall(m.u32(o + 0x24), 4, rule);
      }
      return 1;
    } finally { R.sp = E; }
  }
  // 006e1160 NEWS_FILTER vf17 (key): the rule of the key (unsigned
  // compares): 'ncfr' 0x0c 006e0b10, 'nsfr' 0x0c 006e1450, 'ncor' 0x18
  // 006e0f60, 'nclr' 0x10 006e0cc0 (the last two not in save 222); else 0
  function newsRuleMake(R, k) {
    k = u32(k);
    const mk = (n, ctor) => { const q = newMem(R, n); return q === 0 ? 0 : u32(R.call(ctor, q)); };
    if (k > 0x6e636f72) return k === 0x6e736672 ? mk(0xc, 0x006e1450) : 0;
    if (k === 0x6e636f72) return mk(0x18, 0x006e0f60);
    if (k === 0x6e636672) return mk(0xc, 0x006e0b10);
    if (k === 0x6e636c72) return mk(0x10, 0x006e0cc0);
    return 0;
  }
  // 006e1fb0 SQUAD_FILTER vf17 (key): 'psfr' 0x18 006e18f0, 'sqfr' 0x14
  // 006e2400, 'vpfr' 0x0c 006e00f0 (0, 0, 0); else 0
  function squadRuleMake(R, k) {
    k = u32(k);
    const mk = (n, f) => { const q = newMem(R, n); return q === 0 ? 0 : u32(f(q)); };
    if (k === 0x70736672) return mk(0x18, q => R.call(0x006e18f0, q));
    if (k === 0x73716672) return mk(0x14, q => R.call(0x006e2400, q));
    if (k === 0x76706672) return mk(0xc, q => R.call(0x006e00f0, q, 0, 0, 0));
    return 0;
  }
  // the rules: constructors (+4 a flag byte) and reads (vf2)
  // 006e00f0 HIDE_PLAYER_FILTER_RULE (a, b, c): bytes +8..+0xa
  function hideRuleNew(R, o, a, b, c) {
    const m = R.m;
    m.w8(o + 8, a); m.w8(o + 4, 1); m.w32(o, 0x00c0326c); m.w8(o + 9, b); m.w8(o + 0xa, c);
    return o;
  }
  // 006e01c0: three bytes, results ignored; 1
  function hideRuleRead(R, o, s) { r8(R, s, o + 8); r8(R, s, o + 9); r8(R, s, o + 0xa); return 1; }
  // 006e0b10 NEWS_CATEGORY_FILTER_RULE, 006e1450 NEWS_STATUS_FILTER_RULE
  function twoByteRuleNew(R, o, vt) { const m = R.m; m.w8(o + 4, 0); m.w32(o, vt); m.w8(o + 8, 0); m.w8(o + 9, 0); return o; }
  // 006e0bc0: two bytes; 0 at a failure
  function newsCategoryRead(R, o, s) { if (!r8(R, s, o + 8)) return 0; return r8(R, s, o + 9) ? 1 : 0; }
  // 006e14f0: one byte; the read's result
  function newsStatusRead(R, o, s) { return r8(R, s, o + 8); }
  // 0049be40 (this, tag): the filter list of the versions before 0x6a
  // (00771570 makes one tagged 'tlfn' when the list at -0x194 is there): an
  // empty array at +0, the list part at +0x10, the tag at +0x14; not in
  // save 222
  function taggedListNew(R, o, tag) {
    const m = R.m;
    m.w32(o + 4, 0); m.w32(o + 8, 0); m.w32(o + 0xc, 0);
    m.w32(o + 0x10, 0x00ae1f7c); m.w32(o, 0x00aee2f4); m.w32(o + 0x10, 0x00aee2c8);
    m.w32(o + 0x14, tag);
    return o;
  }
  // 006e0cc0 (the 'nclr' rule, 0x10) and 006e0f60 (the 'ncor' rule,
  // 0x18: a text at +0xc copied from the one at 00eedc3c); not in save 222
  function nclrRuleNew(R, o) { const m = R.m; m.w8(o + 4, 0); m.w32(o, 0x00c03330); m.w8(o + 8, 0); m.w32(o + 0xc, 0); return o; }
  function ncorRuleNew(R, o) {
    const m = R.m;
    m.w8(o + 4, 0); m.w32(o, 0x00c0334c); m.w8(o + 8, 2);
    R.call(0x0097ac50, u32(o + 0xc), 0x00eedc3c);
    return o;
  }
  // 006e18f0 POSITION_FILTER_RULE: a 0xfff position mask at +0xc after
  // a vtable-like constant at +8; bytes +0x11..+0x16 cleared
  function positionRuleNew(R, o) {
    const m = R.m;
    m.w8(o + 4, 1); m.w32(o, 0x00c03464); m.w32(o + 8, 0x00ab5410); m.w16(o + 0xc, 0xfff);
    for (let k = 0x11; k <= 0x16; k++) m.w8(o + k, 0);
    return o;
  }
  // 006e1a80: u16 +0xc (result ignored), then its bits spread into the
  // bytes +0x10..+0x16; 1
  function positionRuleRead(R, o, s) {
    const m = R.m;
    r16(R, s, o + 0xc);
    const v = m.u16(o + 0xc);
    m.w8(o + 0x10, v & 1);
    m.w8(o + 0x11, (v & 0x2006) !== 0 ? 1 : 0);
    m.w8(o + 0x13, (v >> 6) & 1);
    m.w8(o + 0x12, (v & 0x38) !== 0 ? 1 : 0);
    m.w8(o + 0x15, (v >> 9) & 1);
    m.w8(o + 0x14, ((v & 0xff) >> 7) & 1);
    m.w8(o + 0x16, (v >> 11) & 1);
    return 1;
  }
  // 006e2400 SQUAD_FILTER_RULE
  function squadRuleNew(R, o) {
    const m = R.m;
    m.w8(o + 4, 1); m.w32(o, 0x00c035b8); m.w32(o + 8, 0); m.w32(o + 0xc, 0); m.w8(o + 0x10, 0); m.w8(o + 0x11, 0);
    return o;
  }
  // 006e24f0: two tagged u32, two bytes, results ignored; 1
  function squadRuleRead(R, o, s) {
    r32t(R, s, o + 8); r32t(R, s, o + 0xc); r8(R, s, o + 0x10); r8(R, s, o + 0x11);
    return 1;
  }

  // -- W1-Z3: reached on the later saves only (not run in save 222) ---------
  // 006e02d0 NATION_FILTER (0x28, made by 004410f0): a FILTER (009b1130)
  // with its vftable and +0x20 = 1
  function nationFilterNew(R, o) { R.call(0x009b1130, o); R.m.w32(o, 0x00c0328c); R.m.w32(o + 0x20, 1); return o; }
  // 006e0310 NATION_FILTER vf17 (key): 'ntfr' a 0x2c NATION_FILTER_RULE
  // (006e0a70 with 0, 0, 0); 'cnfr' 006e0020 (1) (not ported: no save
  // reaches it); else 0
  function nationRuleMake(R, k) {
    k = u32(k);
    if (k === 0x636e6672) throw new Rt.Unported('0x006e0020 not ported (006e0310: the cnfr rule)');
    if (k !== 0x6e746672) return 0;
    const q = newMem(R, 0x2c);
    return q === 0 ? 0 : u32(R.call(0x006e0a70, q, 0, 0, 0));
  }
  // 006e06f0 NATION_FILTER_BASE_RULE (a, b): flag +4 = 1, two empty step
  // arrays at +8 and +0x18 (vftable 00ab631c), +0x28 = b, +0x29 = a
  function nationBaseRuleNew(R, o, a, b) {
    const m = R.m;
    m.w8(o + 4, 1); m.w32(o, 0x00c032dc);
    m.w32(o + 0xc, 0); m.w32(o + 0x10, 0); m.w32(o + 0x14, 0); m.w32(o + 8, 0x00ab631c);
    m.w32(o + 0x1c, 0); m.w32(o + 0x20, 0); m.w32(o + 0x18, 0x00ab631c);
    m.w32(o + 0x24, 0); m.w8(o + 0x28, b); m.w8(o + 0x29, a);
    return o;
  }
  // 006e0a70 NATION_FILTER_RULE (a, b, c): the base (c, 0), its vftable,
  // 006e0a00 (a), 006e08b0 (b)
  function nationRuleNew(R, o, a, b, c) {
    R.call(0x006e06f0, o, c, 0);
    R.m.w32(o, 0x00c032f8);
    R.call(0x006e0a00, o, a);
    R.call(0x006e08b0, o, b);
    return o;
  }
  // 006e0a00 (list): the array at +8 emptied (vf6 1, 1), then the list's
  // items appended (not ported: the load passes no list), then the array
  // sorted (qsort, compare 006e0960) when it has data and 2 or more items
  function nationRuleFill(R, o, list) {
    const m = R.m;
    R.vcall(u32(o + 8), 0x18, 1, 1);
    if (list !== 0) throw new Rt.Unported('006e0a00 with a list: not ported');
    const d = m.u32(o + 0xc), n = m.i32(o + 0x10);
    if (d !== 0 && n >= 2) R.call(0x00a4010e, 0, d, n, 4, 0x006e0960);
  }
  // 006e08b0 (x): per item of the array at +8 an entry appended to the
  // array at +0x18; ported for an empty array at +8 only (as 006e0a70
  // leaves it after 006e0a00 with no list)
  function nationRuleMap(R, o) {
    if (R.m.i32(o + 0x10) > 0) throw new Rt.Unported('006e08b0 with items: not ported');
  }
  // 006e03c0 NATION_FILTER_BASE_RULE vf2 (stream): u8 +0x28, u8 +0x29, a
  // u32 count (the frame's local), the arrays at +0x18 and +8 emptied
  // (vf6 1, 1), then count + 1 times (from count down to 0; none when the
  // count is negative) a u32 (into the stream argument's slot) inserted at
  // index 0 (vf2) of +0x18, another inserted at index 0 of +8. Results not
  // checked; 1. 006e07e0 (NATION_FILTER_RULE vf2) calls it and returns 1.
  function nationRuleRead(R, o, s) {
    const m = R.m;
    const E = frame(R, 4);
    const cnt = u32(E - 4);
    const v = argSlot(R, s);
    try {
      r8(R, s, o + 0x28); r8(R, s, o + 0x29);
      r32(R, s, cnt);
      R.vcall(u32(o + 0x18), 0x18, 1, 1);
      R.vcall(u32(o + 8), 0x18, 1, 1);
      for (let k = m.i32(cnt); k >= 0; k = m.i32(cnt)) {
        r32(R, s, v);
        R.vcall(u32(o + 0x18), 8, m.u32(v), 0);
        r32(R, s, v);
        R.vcall(u32(o + 8), 8, m.u32(v), 0);
        m.w32(cnt, u32(k - 1));
      }
      return 1;
    } finally { R.sp = E; }
  }
  // 009a8820 (step array vf2: value, index): grows by 10 when full
  // (00401050), moves the items from index up by one, stores the value at
  // index and counts it
  function insertAt(R, o, v, i) {
    const m = R.m;
    i = i | 0;
    if (m.u32(o + 8) === m.u32(o + 0xc)) {
      const c = u32(m.u32(o + 0xc) + 10);
      m.w32(o + 0xc, c);
      m.w32(o + 4, R.call(0x00401050, NEW_HANDLER_THIS, m.u32(o + 4), u32(c << 2)));
    }
    const d = m.u32(o + 4);
    for (let k = m.i32(o + 8); k > i; k--) m.w32(u32(d + k * 4), m.u32(u32(d + k * 4 - 4)));
    m.w32(o + 8, u32(m.u32(o + 8) + 1));
    m.w32(u32(m.u32(o + 4) + i * 4), v);
  }
  // 004b4510 MEDIA_DECISION (0x28): bytes +4 / +0x18 0xff, u16 +0x1a and
  // +0x1c -1, +8..+0x14 0, a short date at +0x20 (year 1900, day 0)
  function mediaDecisionNew(R, o) {
    const m = R.m;
    m.w32(o, 0x00af07b4); m.w32(o + 0x20, 0x00ab53bc); m.w16(o + 0x26, 0x76c); m.w16(o + 0x24, 0);
    m.w8(o + 4, 0xff);
    for (const k of [8, 0xc, 0x10, 0x14]) m.w32(o + k, 0);
    m.w8(o + 0x18, 0xff); m.w16(o + 0x1a, 0xffff); m.w32(o + 0x1c, 0xffffffff);
    m.w16(o + 0x26, 0x76c); m.w16(o + 0x24, 0);
    return o;
  }
  // 00781bb0 MEDIA_DECISION vf2 (stream): u8 +4, two people +8 / +0xc
  // (00741360), two teams +0x10 / +0x14 (0073bf10), u8 +0x18, u16 +0x1a,
  // u32 +0x1c, the date +0x20 (vf +0x10); 0 at the first failure
  function mediaDecisionRead(R, o, s) {
    if (!r8(R, s, o + 4)) return 0;
    for (const k of [8, 0xc]) if (!(R.call(0x00741360, 0x00d54ec8, u32(o + k), s) & 0xff)) return 0;
    for (const k of [0x10, 0x14]) if (!(R.call(0x0073bf10, 0x00d54ec8, u32(o + k), s) & 0xff)) return 0;
    if (!r8(R, s, o + 0x18) || !r16(R, s, o + 0x1a) || !r32(R, s, o + 0x1c)) return 0;
    return (R.vcall(u32(o + 0x20), 0x10, s) & 0xff) ? 1 : 0;
  }
  // 007706c0 (a ring of 20 dwords, vf1: value): the block (0x50, msvcr71
  // realloc retried through 00973fe0) made on first use; when full the
  // oldest is dropped (start +0xc advances, wrapping at 20); the value goes
  // to (start + count) mod 20 (signed bytes) and the count +8 grows
  function ringAdd20(R, o, v) {
    const m = R.m;
    if (m.u32(o + 4) === 0) {
      let q = R.realloc(0, 0x50);
      while (q === 0) { R.call(0x00973fe0, NEW_HANDLER_THIS); q = R.realloc(0, 0x50); }
      m.w32(o + 4, q);
    }
    if (m.u8(o + 8) === 0x14) {
      const c = (m.u8(o + 0xc) + 1) & 0xff;
      m.w8(o + 0xc, c);
      if (c === 0x14) m.w8(o + 0xc, 0);
      m.w8(o + 8, 0x13);
    }
    let a = (m.u8(o + 0xc) + m.u8(o + 8)) & 0xff;
    if (s8(a) >= 0x14) a = (a + 0xec) & 0xff;
    m.w32(u32(m.u32(o + 4) + s8(a) * 4), v);
    m.w8(o + 8, (m.u8(o + 8) + 1) & 0xff);
  }

  const PORTS = {
    0x00742a00: (R, c, s, db, a3, k) => tableLoadH(R, 0x00742a00, c, s, db, a3, k),
    0x00746a40: (R, c, s, db, a3, k) => tableLoadH(R, 0x00746a40, c, s, db, a3, k),
    // constructors (the template passes 1 for `top`)
    0x00401680: (R, c, top) => virtualNew(R, c, top & 0xff),
    0x00721ef0: (R, c) => retiredNew(R, c),
    0x00798010: (R, c, top) => officialNew(R, c, top & 0xff),
    0x0076e5f0: (R, c, top) => playerNew(R, c, top & 0xff),
    0x0079a2f0: (R, c, top) => bothNew(R, c, top & 0xff),
    0x00771c90: (R, c, top) => humanNew(R, c, top & 0xff),
    0x007999d0: (R, c) => attrNew(R, c),
    0x0078c9e0: (R, c) => attrPartNew(R, c),
    0x0078c980: (R, c) => attrPartClear(R, c),
    0x0078ca00: (R, c, s) => attrPartRead(R, c, s),
    0x00797860: (R, c) => injuriesNew(R, c),
    0x007a5a00: (R, c) => zero16(R, c),
    0x0078fc50: (R, c) => offerNew(R, c),
    0x00764e20: (R, c) => contractNew(R, c),
    0x00522ca0: (R, c) => fullContractNew(R, c),
    0x006bfab0: (R, c) => loanNew(R, c),
    0x00767fc0: (R, _c, t) => contractMake(R, t),
    0x00785460: (R, c) => datedPairNew(R, c),
    0x00782a40: (R, c) => banNew(R, c),
    0x004c4640: (R, c) => shortFixtureNew(R, c),
    0x007a5b40: (R, _c, t) => bookingMake(R, t),
    0x0076eed0: (R, c) => optionsInit(R, c),
    0x0076ee40: (R, c) => timerHolderNew(R, c),
    0x00998fb0: (R, c, k, t) => timerNew(R, c, k, t),
    0x0078fec0: (R, c) => nonPlayerClear(R, c),
    // lists, arrays, references
    0x00726ca0: (R, c, v, own) => listAddValue(R, c, v, own),
    0x005d9c60: (R, c, p, own) => offerNode(R, c, p, own),
    0x005db8f0: (R, c, p, own) => offerListAdd(R, c, p, own),
    0x00522aa0: (R, c, x, y) => append8Cap3(R, c, x, y),
    0x006a4ef0: (R, c, v) => append4Cap1(R, c, v),
    0x004ccad0: (R, c, v) => ringAdd(R, c, v),
    0x00761720: (R, c, mk) => relationsOf(R, c, mk),
    0x00404730: (R, c, i) => holderGet(R, c, i),
    0x00734f80: (R, _c, out, s, h) => refByIndex(R, out, s, h, 0x0072fa00),
    0x00468500: (R, _c, out, s, h) => refByIndex(R, out, s, h, 0x00466f40),
    0x0073bbe0: (R, c, out, s) => refRecord(R, c, out, s),
    0x0073bf10: (R, c, out, s) => refTeam(R, c, out, s),
    0x00741360: (R, c, out, s) => refPerson(R, c, out, s),
    0x0076ee20: (R, c, it) => humanListAdd(R, c, it),
    0x0099be80: (R, _c, s) => keyedRead(R, s),
    0x0099be20: (R, _c, a, b) => keyedMake(R, a, b),
    0x00722910: (R, _c, b, flag) => roleOk(b, flag),
    0x00523810: (R, c, on) => setFlag0(R, c, on),
    // reads
    0x00723340: personRead,
    0x00799af0: viaPersonRead,
    0x004023e0: thunk(0x0072a010), 0x0072a010: virtualRead,
    0x00796e30: retiredRead,
    0x00790a80: thunk(0x0078ff00), 0x0078ff00: nonPlayerRead,
    0x0076e5e0: thunk(0x0076df50), 0x0076df50: playerRead,
    0x0079a430: thunk(0x00799fc0), 0x00799fc0: bothRead,
    0x00798130: thunk(0x00797ab0), 0x00797ab0: officialRead,
    0x00771c80: thunk(0x00771570), 0x00771570: humanRead,
    0x00761770: commonRead,
    0x0079a660: (R, c, s) => relationsRead(R, c, s),
    0x00974330: (R, c, p) => read64Swap(R, c, p),
    0x00762480: (R, c, s, db) => contractRead(R, c, s, db),
    0x00764790: (R, c, s) => clauseRead(R, c, s),
    0x0078cdf0: (R, c, s, db) => fullContractRead(R, c, s, db),
    0x0079bc60: (R, c, s, db) => loanRead(R, c, s, db),
    0x0078fca0: (R, c, s, db) => offerRead(R, c, s, db),
    0x00797150: (R, c, s, db) => injuriesRead(R, c, s, db),
    0x00772070: (R, c, s) => injuryRead(R, c, s),
    0x007834b0: (R, c, s) => shortFixtureRead(R, c, s),
    0x00775650: (R, c, s) => fixtureNameRead(R, c, s),
    0x00782a90: (R, c, s, db) => banRead(R, c, s, db),
    0x00782930: (R, c, s) => byteThenId(R, c, s),
    0x00783750: (R, c, s, db) => fixtureDetailRead(R, c, s, db),
    0x00775020: (R, c, s) => fourIds(R, c, s),
    0x00785320: (R, c, s, db) => datedPairRead(R, c, s, db),
    0x00782620: (R, c, s) => formRead(R, c, s),
    0x00782470: (R, c, s) => teamFormRead(R, c, s),
    0x00782360: (R, c, s) => formMatchRead(R, c, s),
    0x00782090: (R, c, s) => ratingsRead(R, c, s),
    0x007a5c20: (R, c, s) => bookingRead(R, c, s),
    0x007a5a20: (R, c, s) => eightU16(R, c, s),
    0x00799330: (R, c, s, db) => attrRead(R, c, s, db),
    0x00799250: (R, c, s, db) => attrTailRead(R, c, s, db),
    0x0076e920: (R, c, s) => idAndU16(R, c, s),
    0x0076e9e0: (R, c, s) => optionsRead(R, c, s),
    0x0076e960: (R, c, s) => optionRead(R, c, s),
    0x0079c600: (R, c, s) => textsRead(R, c, s),
    // person types 6 and 8 (constructors, reads behind their thunks)
    0x00723220: (R, c, top) => type6New(R, c, top & 0xff),
    0x00726de0: (R, c, top) => type8New(R, c, top & 0xff),
    0x007232c0: thunk(0x0079c470), 0x0079c470: type6Read,
    0x00726f30: thunk(0x0079c8a0), 0x0079c8a0: type8Read,
    // the keyed objects (0099be20's registry)
    0x0044a9e0: factory(0x20, 0x0044aa40, 0x10),
    0x0044acd0: factory(0x1c, 0x0044ad30, 0x10),
    0x00445740: factory(0x28, 0x006e10f0, 0),
    0x00445bc0: factory(0x28, 0x006e1f80, 0),
    0x0044aa40: (R, c) => teamFilterListNew(R, c),
    0x0044ad30: (R, c) => newsFilterListNew(R, c),
    0x0044ac30: factory(0x18, 0x0044ac90, 0x10),
    0x0044ac90: (R, c) => shortFilterListNew(R, c, 0x746c7374, 0x00ae208c, 0x00ae2060),
    0x0044ab90: factory(0x18, 0x0044abf0, 0x10),
    0x004410f0: factory(0x28, 0x006e02d0, 0),
    0x006e02d0: (R, c) => nationFilterNew(R, c),
    0x006e0310: (R, _c, k) => nationRuleMake(R, k),
    0x006e06f0: (R, c, a, b) => nationBaseRuleNew(R, c, a, b),
    0x006e0a70: (R, c, a, b, d) => nationRuleNew(R, c, a, b, d),
    0x006e0a00: (R, c, l) => { nationRuleFill(R, c, l); },
    0x006e08b0: (R, c) => { nationRuleMap(R, c); },
    0x006e03c0: (R, c, s) => nationRuleRead(R, c, s),
    0x006e07e0: (R, c, s) => { R.call(0x006e03c0, c, s); return 1; },
    0x009a8820: (R, c, v, i) => { insertAt(R, c, v, i); },
    0x004b4510: (R, c) => mediaDecisionNew(R, c),
    0x00781bb0: (R, c, s) => mediaDecisionRead(R, c, s),
    0x007706c0: (R, c, v) => { ringAdd20(R, c, v); },
    0x0044abf0: (R, c) => shortFilterListNew(R, c, 0x686c7374, 0x00ae2030, 0x00ae2004),
    0x0044aab0: (R, c, v) => appendGrow10(R, c, v, true),
    0x009b3300: (R, c, v) => appendGrow10(R, c, v, false),
    0x00457030: (R, c, n, clear) => resize4(R, c, n, clear),
    0x009b0b60: (R, c, s) => filterListRead(R, c, s),
    0x004f4e00: (R, c, s) => teamFilterListRead(R, c, s),
    0x0044ada0: (R, c, s) => newsFilterListRead(R, c, s),
    0x009b1130: (R, c) => filterNew(R, c),
    0x006e10f0: (R, c) => newsFilterNew(R, c),
    0x006e1f80: (R, c) => squadFilterNew(R, c),
    0x009b0a70: (R, c, s) => filterRead(R, c, s),
    0x006e1160: (R, _c, k) => newsRuleMake(R, k),
    0x006e1fb0: (R, _c, k) => squadRuleMake(R, k),
    0x006e00f0: (R, c, a, b, d) => hideRuleNew(R, c, a, b, d),
    0x006e01c0: (R, c, s) => hideRuleRead(R, c, s),
    0x006e0b10: (R, c) => twoByteRuleNew(R, c, 0x00c03314),
    0x006e1450: (R, c) => twoByteRuleNew(R, c, 0x00c033d0),
    0x006e0bc0: (R, c, s) => newsCategoryRead(R, c, s),
    0x006e14f0: (R, c, s) => newsStatusRead(R, c, s),
    0x006e18f0: (R, c) => positionRuleNew(R, c),
    0x006e0cc0: (R, c) => nclrRuleNew(R, c),
    0x0049be40: (R, c, tag) => taggedListNew(R, c, tag),
    // 00401860: `xor al, al; ret` (a vftable slot many classes share; the
    // contract reads call it through vf when the version is old); not in save 222
    0x00401860: () => 0,
    0x006e0f60: (R, c) => ncorRuleNew(R, c),
    0x006e1a80: (R, c, s) => positionRuleRead(R, c, s),
    0x006e2400: (R, c) => squadRuleNew(R, c),
    0x006e24f0: (R, c, s) => squadRuleRead(R, c, s),
  };

  const api = { PORTS, H_INSTANCES, tableLoadH };
  if (node && module.exports) module.exports = api;
  else root.CMGameDbPeople = api;
})(this);
