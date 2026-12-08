// An AI manager picks its tactics during a match (P3-E4): 00968f30
// MATCH_MANAGER::load_tactics, with 006a6660 (take a tactic from the game's
// library) and 008bd120 (TACTICS assignment). Ported from cm0304.exe 4.1.5
// (the target, plan D3) and compared with it (tools/match-oracle/
// groups_p3e4.py).
//
// load_tactics weighs the manager's mentality (+0x884, moved by the "go
// for it" / "hold on" flags +0x880 / +0x890), a draw on the match RNG
// against the manager's +0x7bc, the minutes left, the score (+0x8cc and
// the aggregate tests) and the manager's preferred style (+0x875), and
// loads one of the library's tactics into its TACTICS (+0x8f0), noting the
// choice as a code in +0xd2c (the previous code moves to +0xd30). Then the
// squad's role positions are copied into +0x80c / +0x83a.
//
// 4.1.0 -> 4.1.5: a "behind or close" flag (score difference against the
// minutes left, file version 0xdb on) gates most attacking choices; styles
// 0x10 and 0x15 get tactics 0x1c and 0x1b (version 0xdc on); the manager's
// fields from 0x8ec moved by 4; the library lookup takes the file version.
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const C = node ? require('./cint.js') : root.CInt;
  const R = node ? require('./random.js') : root.CMRandom;
  const AC = node ? require('./act-common.js') : root.CMActCommon;
  const Q = node ? require('./cached.js') : root.CMCached;
  const SH = node ? require('./squad-helpers.js') : root.CMSquadHelpers;
  const TS = node ? require('./tactic-slots.js') : root.CMTacticSlots;
  const SA = node ? require('./string-alloc.js') : root.CMStringAlloc;
  const ST = node ? require('./start.js') : root.CMStart;
  const U = node ? require('./unpack.js') : root.CMUnpack;
  const TL = node ? require('./tactic-library.js') : root.CMTacticLibrary;

  const { div } = C;
  const SERVER_ID = 0x00d0d317;     // byte: the tactic server's process id (4.1.0 00cf9317)
  const COUNTER = 0x00eecc48;       // a static call counter (1..6, then 999)
  const TEMP_A = 0x00dbf118;        // scratch global: the draw is kept here
  const ABS_SCRATCH = 0x00ea5a8c;   // scratch global the original's abs() spills to
  const TACTICS = 0x8f0;

  class Unported extends Error {}

  // -- the stack local (a PLAYER_TACTICS) -----------------------------------
  // The original builds a role record on its stack; here it lives in a
  // small window at an address no real memory uses.
  const FRAME = 0xfffff400, FSIZE = 0x60;
  function frame(m) {
    const b = new DataView(new ArrayBuffer(FSIZE));
    const at = a => { const o = ((a >>> 0) - FRAME) >>> 0; return o < FSIZE ? o : -1; };
    const mm = Object.create(m);
    mm.u8 = a => { const o = at(a); return o < 0 ? m.u8(a) : b.getUint8(o); };
    mm.i8 = a => { const o = at(a); return o < 0 ? m.i8(a) : b.getInt8(o); };
    mm.u16 = a => { const o = at(a); return o < 0 ? m.u16(a) : b.getUint16(o, true); };
    mm.i16 = a => { const o = at(a); return o < 0 ? m.i16(a) : b.getInt16(o, true); };
    mm.u32 = a => { const o = at(a); return o < 0 ? m.u32(a) : b.getUint32(o, true); };
    mm.i32 = a => { const o = at(a); return o < 0 ? m.i32(a) : b.getInt32(o, true); };
    mm.w8 = (a, v) => { const o = at(a); if (o < 0) m.w8(a, v); else b.setUint8(o, v & 0xff); };
    mm.w16 = (a, v) => { const o = at(a); if (o < 0) m.w16(a, v); else b.setUint16(o, v & 0xffff, true); };
    mm.w32 = (a, v) => { const o = at(a); if (o < 0) m.w32(a, v); else b.setUint32(o, v >>> 0, true); };
    return mm;
  }

  // 008bd120 (008b35b0) TACTICS::operator=: the three names (STRING
  // assignment), +0x2a .. +0x2f, the flag words +0x3ba .. +0x3c5 and the
  // eleven role records (all but their vtables). Returns t.
  function assign(m, t, src) {
    SA.assign(m, t + 6, src + 6);
    SA.assign(m, t + 0x12, src + 0x12);
    SA.assign(m, t + 0x1e, src + 0x1e);
    m.w32(t + 0x2a, m.u32(src + 0x2a));
    m.w8(t + 0x2e, m.u8(src + 0x2e));
    m.w8(t + 0x2f, m.u8(src + 0x2f));
    m.w32(t + 0x3ba, m.u32(src + 0x3ba));
    m.w32(t + 0x3be, m.u32(src + 0x3be));
    m.w32(t + 0x3c2, m.u32(src + 0x3c2));
    for (let k = 0; k < 11; k++) TS.assignRole(m, t + 0x30 + 0x52 * k, src + 0x30 + 0x52 * k);
    return t;
  }

  // 006a6660 (006a2210): TACTICS t takes tactic `idx` of the game's
  // library; `ver` is the file version (MATCH+6). The library is asked from
  // version 0xdd on, and at 0xdc for the first 0x1b tactics when the
  // server's +0x38 is clear; the index must be within the server's count
  // (+0x10) and the list must hold a record. Returns 1 when loaded.
  // Otherwise the original reads the tactic from a file on disk (version
  // 0xdb when ver is 0xdc): that branch is not ported. It is disk I/O, and a
  // match never reaches it: archives carry version 0xe0 and every index
  // load_tactics asks is within the library.
  function fromLibrary(m, t, idx, ver) {
    const id = m.u8(SERVER_ID);
    const server = TL.process(m, id);
    const i = C.i16(idx), v = C.i16(ver);
    // The fixtures' block probes (groups_p3e4.py) may stop here instead.
    const toDisk = () => {
      if (m.hooks && m.hooks.tacticFromDisk) return m.hooks.tacticFromDisk(i, v);
      throw new Unported(`006a6660: tactic ${i} from disk (version ${v}; not ported)`);
    };
    if (server !== 0 && (m.u8(server + 0x38) !== 0 || i >= 0x1b)) {
      if (v <= 0xdc) return toDisk();
    } else if (v < 0xdc || server === 0) {
      return toDisk();
    }
    if (i < 0 || i >= m.i16(server + 0x10)) return toDisk();
    const rec = TL.get(m, server + 8, idx);
    if (rec === 0) return toDisk();
    assign(m, t, rec);
    return 1;
  }

  // 008bc900: role record `i` (a byte; 0 past 10) of TACTICS t into dst,
  // all but the vtable.
  function roleInto(m, t, i, dst) {
    i &= 0xff;
    TS.assignRole(m, dst, t + 0x30 + 0x52 * (i < 0xb ? i : 0));
  }

  const abs = v => (v < 0 ? (-v) | 0 : v);
  const mod = (a, b) => a % b;             // C remainder (a >= 0 here)

  // 00968f30 (0095ca60)
  function load(m, g, opt) {
    if (m.u32(g + 0x68) === 0) throw new Unported('00968f30: manager without a match (error log 00981500 not ported)');
    let n = (m.i32(COUNTER) + 1) | 0;
    m.w32(COUNTER, n);
    if (n === 7) m.w32(COUNTER, 999);
    let ebp = m.i32(g + 0x884);
    const f = frame(m);
    const LOCAL = FRAME;
    U.playerTacticsCtor(f, LOCAL);
    let flag = 0;
    if (m.u8(g + 0x890) !== 0) ebp = (ebp + 10) | 0;
    if (m.u8(g + 0x880) !== 0) ebp = (ebp - 10) | 0;
    if (m.u8(g + 0x873) !== 0 || SH.flagStage(m, m.u32(g + 0x68)) === 1) {
      if (m.u8(g + 0x890) === 0 && m.u8(g + 0x880) === 0) ebp = div((Math.imul(ebp, 0x46) + 0x12c) | 0, 100);
    }
    const mood = m.i8(g + 0x7bc);
    m.w32(TEMP_A, R.randLogged(m, g, mood));
    m.w32(g + 0xd30, m.u32(g + 0xd2c));
    let left;
    {
      const mt = m.u32(g + 0x68);
      left = m.u8(mt + 4) !== 0 ? AC.minutesLeft(m, mt, 0) & 0xff : 0x5a;
    }
    const team = () => m.u32(g + 0x6c);
    const behind = () => Q.teamCompare(m, team(), 0, false) !== 0;      // 008cd830
    const ahead = () => Q.teamCompare(m, team(), 0, true) !== 0;        // 008cd730
    const ver = () => m.u16(m.u32(g + 0x68) + 6);
    // the "behind or close" flag
    if (ver() < 0xdb) flag = 1;
    else {
      let d = m.i32(g + 0x8cc);
      m.w32(ABS_SCRATCH, d);
      let set = false;
      if (abs(d) >= 5) set = true;
      else {
        d = m.i32(g + 0x8cc);
        let test = left < ((d * 2 + 5) | 0) || left === 0 ? behind() : false;
        if (test) set = true;
        else {
          const c = m.i32(g + 0x8cc);
          const cube = Math.imul(Math.imul(c, c), c);
          m.w32(ABS_SCRATCH, cube);
          if (left < abs(cube) && !behind() && m.i32(g + 0x8cc) < -1) set = true;
        }
      }
      if (set) flag = 1;
    }

    const half = div(mood, 2);
    const drawn = () => m.u32(TEMP_A) !== 0;
    // the attacking choices: mentality above `lim`, not ahead, a draw, the flag
    const attack = lim => ebp > lim && !ahead() && drawn() && flag !== 0;
    const t = g + TACTICS;
    let idx, code;
    const pick = (i, c) => { idx = i; code = c; };

    choose: {
      if (attack(0x1d)) {
        if (left > half + 2) pick(0xb, 0x14e);
        else if (behind()) pick(7, 0xeb);
        else pick(0xb, 0x14e);
        break choose;
      }
      if (attack(0x1c)) {
        if (left > half + 2) pick(0xc, 0x157);
        else if (behind()) pick(8, 0xf4);
        else pick(0xc, 0x157);
        break choose;
      }
      if (attack(0x1b)) {
        if (left > half + 2) pick(0xe, 0x157);
        else if (behind()) pick(9, 0xfd);
        else pick(0xe, 0x157);
        break choose;
      }
      if (m.u8(g + 0x880) === 0) {
        const s = m.u8(g + 0x875);
        if (s === 9) { pick(0xc, 0x157); break choose; }
        if (s === 5) { pick(0xe, 0x1a8); break choose; }
      }
      if (attack(0x1a)) {
        if (left > half + 2) pick(0xc, 0x157);
        else if (behind()) pick(0xa, 0x145);
        else pick(0xc, 0x157);
        break choose;
      }
      if (attack(0x19)) {
        if (left > half + 2) pick(6, 0x1b1);
        else if (behind()) pick(0xb, 0x14e);
        else pick(6, 0x1b1);
        break choose;
      }
      if (ebp > 0x16 && drawn() && left <= half + 5 && flag !== 0) { pick(0xc, 0x157); break choose; }
      if (ebp > 0x12 && drawn() && left <= half + 0xa) { pick(0xe, 0x1a8); break choose; }
      if (m.u8(g + 0x880) === 0) {
        if (m.u8(g + 0x875) === 4) { pick(6, 0x1b1); break choose; }
        if (m.u8(g + 0x875) === 0xa) { pick(0x12, 0xd54); break choose; }
        if (m.u8(g + 0x875) === 0xb) { pick(0x13, 0xd5d); break choose; }
        if (m.u8(g + 0x875) === 0xc) { pick(0x14, 0x10e1); break choose; }
      }
      const s = m.u8(g + 0x875);
      if (s === 0x12) { pick(0x1a, 0x1087); break choose; }
      if (s === 0x13) { pick(0x19, 0xa15f); break choose; }
      if (s === 0x14) { pick(0x18, 0x1024); break choose; }
      if (ebp > 0x10 && drawn() && left <= half + 0xa) {
        if (mod(m.i32(g + 8), 4) !== 0 || flag === 0) pick(6, 0x1b1);
        else pick(0x10, 0x20b);
        break choose;
      }
      if (s === 8) { pick(0xf, 0x1c3); break choose; }
      const v = ver();
      // few players left, or fewer than the opponents, early on
      const short = () => m.i32(g + 0x88c) < ((0xd - ebp) | 0) ||
        (() => { const o = m.u32(g + 0x70), mine = m.u32(g + 0x6c); return m.i32(mine + 0x568) < m.i32(o + 0x568); })();
      const mid = () => ((ebp > 0xf) ? pick(2, 0xaca9) : ebp < 5 ? pick(0, 0xacaa) : pick(1, 0xacab));
      const low = () => (ebp > 0xf ? pick(5, 0xcfd1) : ebp < 5 ? pick(3, 0xcfd2) : pick(4, 0xcfd3));
      if (v < 0xd9 && ebp <= 3 && short() && flag !== 0) {
        const c = m.i32(g + 0x800);
        if (c >= 3 && ebp < 0) pick(0x11, 0x21d);
        else if (m.i32(g + 0x7fc) > c) pick(0xf, 0x1c3);
        else pick(0x11, 0x21d);
        break choose;
      }
      if (s === 1) { pick(0x15, 0xcfd5); break choose; }
      if (s === 2) { low(); break choose; }
      if (s === 3) { mid(); break choose; }
      if (v >= 0xdc && s === 0x10) { pick(0x1c, 0x113b); break choose; }
      if (v >= 0xdc && s === 0x15) { pick(0x1b, 0xa548); break choose; }
      if (s === 6) { pick(0xd, 0x160); break choose; }
      if (s === 7) { pick(0x16, 0xa0fc); break choose; }
      if (v >= 0xd9 && ebp <= 3 && short()) {
        const c = m.i32(g + 0x800);
        if (c >= 3 && ebp < 0 && flag !== 0) pick(0x11, 0x21d);
        else if (m.i32(g + 0x7fc) > c && flag !== 0) pick(0xf, 0x1c3);
        else pick(0, 0xacaa);
        break choose;
      }
      if (ebp > 0x11 && m.i32(g + 0x804) > m.i32(g + 0x7fc)) { pick(6, 0x1b1); break choose; }
      if (m.i32(g + 0x7fc) > m.i32(g + 0x800) || mod(m.i32(g + 8), 4) !== 0) { mid(); break choose; }
      low();
    }
    // the library index and the file version (MATCH+6, read before the call)
    // (the fixtures' block probes may stand in for 006a6660)
    const lib = (m.hooks && m.hooks.loadTactic) || fromLibrary;
    const ok = lib(m, t, idx, ver());
    m.w32(g + 0xd2c, code);
    if (ebp < 5) TS.settleSeconds(m, t);
    else ST.formationGrid(m, t);
    if (m.i32(g + 0xd2c) !== m.i32(g + 0xd30)) m.w32(g + 0x8ec, m.u32(m.u32(g + 0x68) + 0xac));
    if ((ok & 0xff) === 0) throw new Unported('00968f30: library tactic not loaded (error log 00981500 not ported)');

    // the squad's role positions
    for (let k = 0; k < m.i8(m.u32(g + 0x6c) + 0x564); k = (k + 1) & 0xff) {
      if (k < 0xb) {
        roleInto(f, t, k, LOCAL);
        m.w16(g + 0x80c + 2 * k, f.u16(LOCAL + 0x34));
        m.w16(g + 0x83a + 2 * k, f.u16(LOCAL + 0x36));
        continue;
      }
      if ((opt & 1) === 0) continue;
      const put = v => m.w16(g + 0x80c + 2 * k, v);
      if (k === 0xb) m.w16(g + 0x822, 1);
      else if (m.i8(m.u32(g + 0x6c) + 0x564) < 0xf) {
        if (k === 0xc) m.w16(g + 0x824, 0x40);
        else if (k === 0xd) m.w16(g + 0x826, 0x10);
        else put(4);
      } else {
        const e = m.i32(g + 0x884);
        if (e > 0xf) { const r = k % 4; put(r < 2 ? 0x40 : r === 2 ? 0x10 : 4); }
        else if (e > 0xa) { const r = k % 3; put(r === 0 ? 0x40 : r === 1 ? 0x10 : 4); }
        else if (e > 5) { const r = k % 4; put(r < 2 ? 0x10 : r === 2 ? 0x40 : 4); }
        else { const r = k % 4; put(r < 2 ? 4 : r === 2 ? 0x10 : 0x40); }
      }
      m.w16(g + 0x83a + 2 * k, 0);
    }
  }

  const api = { load, fromLibrary, assign, roleInto, Unported };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMLoadTactics = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
