// W1-Z5: the match-day set-up's handling of today's fixtures (0061c430,
// under MATCH_DAY's set-up 0061c970, the D2 step 0043cb6e/0061c970#1),
// ported from cm0304.exe 4.1.5. Only save 2007-205 has fixtures on its
// load date; save 222 and the other saves skip this path.
//
// The work is split into blocks (tools/game-oracle/w1z5-blocks.tsv), each
// with a root call whose effect is compared on its own: the root's in/out
// records in a call-level trace of the step (tools/game-oracle/
// w1z5_trace.py; src/test/game-matchday.test.js).
//
// A port is fn(R, ecx, ...stack arguments), as in game-rt.js. `E` is the
// port's entry esp (R.sp when it is called: the return-address slot);
// callees are entered with R.sp at the original's esp for that call (`at` /
// `vat` of game-rules-base.js), the pushed arguments stored there.
// Registered through game-load.js's PORTS.
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const B = node ? require('./game-rules-base.js') : root.CMGameRulesBase;
  const Rt = node ? require('./game-rt.js') : root.CMGameRt;
  const CRT = node ? require('../core/crt.js') : root.CMCrt;
  const { at, vat, saveReg, withRegs } = B;

  const u32 = v => v >>> 0;
  const i8 = v => (v << 24) >> 24;
  const i16 = v => (v << 16) >> 16;

  const P = {};
  const SPEC = {};
  // def(addr, stack args, return width, fn): SPEC feeds the trace checks
  function def(addr, args, ret, fn, extra) {
    P[addr] = fn;
    SPEC[addr] = Object.assign({ args, ret }, extra || {});
  }

  // the secondary base of an object with a virtual base: this + 4 plus the
  // offset at [[this + 4] + 4] (the original reads both again at each use)
  const vbase = (m, p) => u32(p + 4 + (m.u32(u32(m.u32(u32(p + 4)) + 4)) | 0));

  // vtordisp thunks: this moved back by [this - 4], plus k, then a tail
  // jump to f (same esp, so the target runs as if called directly)
  function thunk(addr, k, f, args, ret) {
    def(addr, args, ret, (R, t, ...a) => R.call(f, u32(t - R.m.u32(u32(t - 4)) + k), ...a));
  }

  // ---------------------------------------------------------------------
  // Block 1 (root 006dc9f0): a player's match-day records. Ports of the
  // ACTUAL_PLAYER setters it calls (direct and through the virtual base).
  // ---------------------------------------------------------------------

  // 00769fc0 (ACTUAL_PLAYER vf101): +0x90 = a when a is not 0; eax = a
  def(0x00769fc0, 1, 'u32', (R, t, a) => {
    if (u32(a) !== 0) R.m.w32(u32(t + 0x90), a);
    return u32(a);
  });
  // 007269d0: [this - 0x38] = a; eax = a
  def(0x007269d0, 1, 'u32', (R, t, a) => { R.m.w32(u32(t - 0x38), a); return u32(a); });
  // 007268b0 / 007268d0: the byte at this - 0x90 / - 0x8e (al = a; the
  // rest of eax is the caller's)
  def(0x007268b0, 1, 'u8', (R, t, a) => { R.m.w8(u32(t - 0x90), a & 0xff); return a & 0xff; });
  def(0x007268d0, 1, 'u8', (R, t, a) => { R.m.w8(u32(t - 0x8e), a & 0xff); return a & 0xff; });
  // 0075f420 .. 0075f4c0: the byte at +0xd .. +0x12 of the record at
  // [this - 0x38], when there is one; eax = that pointer
  [[0x0075f420, 0xd], [0x0075f440, 0xe], [0x0075f460, 0xf], [0x0075f480, 0x10], [0x0075f4a0, 0x11],
    [0x0075f4c0, 0x12]].forEach(([addr, off]) => def(addr, 1, 'u32', (R, t, a) => {
    const p = R.m.u32(u32(t - 0x38));
    if (p !== 0) R.m.w8(u32(p + off), a & 0xff);
    return p;
  }));
  // 0076dd20 (behind the thunk 0076dd10): the byte +0x4c of [this - 0x14],
  // a (signed byte) clamped to 1..20; eax = 1, 0x14 or the sign-extended a
  def(0x0076dd20, 1, 'u32', (R, t, a) => {
    const m = R.m;
    const v = i8(a);
    const r = v < 1 ? 1 : v > 0x14 ? 0x14 : v;
    m.w8(u32(m.u32(u32(t - 0x14)) + 0x4c), r & 0xff);
    return u32(r);
  });
  thunk(0x0076dc00, 0xcc, 0x007269d0, 1, 'u32');
  thunk(0x0076db70, 0xcc, 0x007268b0, 1, 'u8');
  thunk(0x0076db80, 0xcc, 0x007268d0, 1, 'u8');
  thunk(0x0076dd00, 0xcc, 0x0075f420, 1, 'u32');
  thunk(0x0076dd10, 0, 0x0076dd20, 1, 'u32');
  thunk(0x0076dd60, 0xcc, 0x0075f440, 1, 'u32');
  thunk(0x0076dd70, 0xcc, 0x0075f460, 1, 'u32');
  thunk(0x0076dd80, 0xcc, 0x0075f480, 1, 'u32');
  thunk(0x0076dd90, 0xcc, 0x0075f4a0, 1, 'u32');
  thunk(0x0076dda0, 0xcc, 0x0075f4c0, 1, 'u32');
  // 0076d8f0: the thunk to 007265e0 (the u32 at this - 0x94; game-db-mgrs2.js)
  thunk(0x0076d8f0, 0xcc, 0x007265e0, 0, 'u32');
  // 0076d330: the u16 at +0x10
  def(0x0076d330, 0, 'u16', (R, t) => R.m.u16(u32(t + 0x10)));
  // 0076adb0 / 0076ad70 (ACTUAL_PLAYER vf99 / vf98): the i16 at +0xe /
  // +0x12, a clamped to 1..10000; eax = 1, 0x2710 or the sign-extended a
  function clampW(off) {
    return (R, t, a) => {
      const v = i16(a);
      const r = v < 1 ? 1 : v > 0x2710 ? 0x2710 : v;
      R.m.w16(u32(t + off), r & 0xffff);
      return u32(r);
    };
  }
  def(0x0076adb0, 1, 'u32', clampW(0xe));
  def(0x0076ad70, 1, 'u32', clampW(0x12));
  // 0076acf0 (ACTUAL_PLAYER vf97): the i16 at +0x10, a clamped to 1..10000.
  // Before that: the virtual base's vf +8 (when it gives 004dd92b, the own
  // vf +0x10 once more), the own vf +0x10, and again when a minus it is at
  // least 2000. All entered at E-0x10; their results are not used. eax is
  // not used by the callers here (null width).
  def(0x0076acf0, 1, null, (R, t, a) => {
    const m = R.m;
    const E = R.sp, sp = u32(E - 0x10);
    if (u32(vat(R, sp, vbase(m, t), 8)) === 0x004dd92b) vat(R, sp, t, 0x10);
    const v = i16(a);
    const cur = i16(vat(R, sp, t, 0x10));
    if ((v - cur | 0) >= 0x7d0) vat(R, sp, t, 0x10);
    const r = v < 1 ? 1 : v > 0x2710 ? 0x2710 : v;
    m.w16(u32(t + 0x10), r & 0xffff);
    return u32(r);
  });
  // 00769f00: the virtual base's vf +0x60 (and when it gives an object, the
  // same again and that object's vf +8), then +0x1c = a. With a = -1 the
  // original computes the value (vf +0xc, +8, +4 and 0067e930): not ported,
  // not reached on the saves.
  def(0x00769f00, 1, 'u32', (R, t, a) => {
    const m = R.m;
    const sp = u32(R.sp - 8);
    if (u32(vat(R, sp, vbase(m, t), 0x60)) !== 0) {
      const o = u32(vat(R, sp, vbase(m, t), 0x60));
      vat(R, sp, o, 8);
    }
    if (u32(a) === 0xffffffff) throw new Rt.Unported('00769f00: the value for -1 (0067e930)');
    m.w32(u32(t + 0x1c), a);
    return u32(a);
  });
  // 006dc9f0 (thiscall, the player): two new records, appended to this's
  // lists +0x9f0 and +0xa00 (each list's vf +4) and handed to the player
  // (vf +0x194; the virtual base's vf +0x134); then the player's setters:
  // the virtual base's vf +0x10c, +0x110 with 0, 00769f00 with 0, vf +0x184
  // .. +0x19c with 10, and its own vf +0x18c, +0x184, +0x188 with -1. Every
  // call is entered at E-0x18. eax: the last setter's.
  //   record 1 (0x50 bytes, 0071d440): vftable 00c02c44, byte +0x4e = 0
  //   record 2 (0x14 bytes): vftable 00bfcb10, bytes +0x13 .. +0xc = 0
  def(0x006dc9f0, 1, 'u32', (R, t, p) => {
    const m = R.m;
    const sp = u32(R.sp - 0x18);
    const NEWP = 0x0071d440;
    let o = u32(at(R, sp, NEWP, t, 0x50));
    if (o !== 0) { m.w32(o, 0x00c02c44); m.w8(u32(o + 0x4e), 0); }
    vat(R, sp, u32(t + 0x9f0), 4, o);
    vat(R, sp, p, 0x194, o);
    o = u32(at(R, sp, NEWP, t, 0x14));
    if (o !== 0) {
      m.w32(o, 0x00bfcb10);
      for (let k = 0x13; k >= 0xc; k--) m.w8(u32(o + k), 0);
    }
    vat(R, sp, u32(t + 0xa00), 4, o);
    vat(R, sp, vbase(m, p), 0x134, o);
    vat(R, sp, vbase(m, p), 0x10c, 0);
    vat(R, sp, vbase(m, p), 0x110, 0);
    at(R, sp, 0x00769f00, p, 0);
    for (let s = 0x184; s <= 0x19c; s += 4) vat(R, sp, vbase(m, p), s, 0xa);
    vat(R, sp, p, 0x18c, 0xffffffff);
    vat(R, sp, p, 0x184, 0xffffffff);
    return vat(R, sp, p, 0x188, 0xffffffff);
  });

  // ---------------------------------------------------------------------
  // Block 2 (root 00732280): picking a club for a player's match-day state
  // (random, from the lists at 00d54f04 / 00d54f08 / 00d54f0c).
  // ---------------------------------------------------------------------

  const RNG = 0x00eee510, RANDOM_BELOW = 0x00982790;
  // 0075ba10 / 0075ba40: the u32 at +0x120 / +0x12c for kind 0xf, +0x124 /
  // +0x130 for 0x10, else +0x128 / +0x134
  const byKind = base => (R, t, k) => R.m.u32(u32(t + base + (k === 0xf ? 0 : k === 0x10 ? 4 : 8)));
  def(0x0075ba10, 1, 'u32', byKind(0x120));
  def(0x0075ba40, 1, 'u32', byKind(0x12c));
  // 00493370: item i (a byte) of the byte-counted array: [[this+4] + 4i];
  // past the count the original logs an error (00981500): not ported
  def(0x00493370, 1, 'u32', (R, t, i) => {
    const m = R.m;
    if ((i & 0xff) >= m.u8(u32(t + 8))) throw new Rt.Unported('00493370: index past the count (00981500)');
    return m.u32(u32(m.u32(u32(t + 4)) + 4 * (i & 0xff)));
  });
  // 00721ad0: by the object's type (its vf +8, entered at E-8), an entry of
  // the table at [00d54ef4] (00418180 with the id, entered at E-0xc); type
  // 17 picks one of two ids by random_below(4); other types give 0
  const TYPE_ID = {
    1: 0x2f0, 2: 0x85, 3: 0x317, 4: 0x6e, 5: 0x2f9, 6: 0x2fb, 7: 0x310, 8: 0x2fd, 9: 0x300, 10: 0x301,
    11: 0x303, 12: 0x304, 13: 0x307, 14: 0x305, 15: 0x308, 16: 0x74, 18: 0x313, 19: 0x314, 20: 0x316,
    21: 0x317, 22: 0x312, 23: 0x2f9, 24: 0x31c, 25: 0x31f, 26: 0x19140, 27: 0x7d, 28: 0x678, 29: 0x31a,
    30: 0x31d, 31: 0x306, 32: 0x2fc, 36: 0x2f2, 38: 0x6c, 39: 0x2fe, 40: 0x302, 41: 0x70, 51: 0x30e,
    66: 0x6e, 68: 0x6e,
  };
  def(0x00721ad0, 0, 'u32', (R, t) => {
    const m = R.m;
    const E = R.sp;
    const ty = u32(vat(R, u32(E - 8), t, 8));
    let id = TYPE_ID[ty];
    if (ty === 17) id = u32(at(R, u32(E - 0xc), RANDOM_BELOW, RNG, 4)) !== 0 ? 0x87 : 0x81;
    if (id === undefined) return 0;
    return u32(at(R, u32(E - 0xc), 0x00418180, m.u32(0x00d54ef4), id));
  });
  // the search of 0097c380 with exact = 0 (0097c3d8): both texts copied, the
  // copies put into capital letters (0097c030, game-new-n4.js) and searched
  // as below; S is its esp, A and B the copies of the text and of the tag
  function inexact(R, t, tag, from, n) {
    const m = R.m, E = R.sp, S = u32(E - 0x3c), A = u32(S + 0x24), B2 = u32(S + 0x18), STATE = u32(S + 0x38);
    const TEB = 0x0efe0000, teb = m.segments.some(g => g.base === TEB);
    m.w32(u32(E - 4), 0xffffffff); m.w32(u32(E - 8), 0x00a88470);
    if (teb) { m.w32(u32(E - 0xc), m.u32(TEB)); m.w32(TEB, u32(E - 0xc)); }
    ['ebp', 'esi', 'edi', 'ebx'].forEach((r, j) => saveReg(R, u32(E - 0x30 - 4 * j), r));
    m.w32(u32(S + 0x10), t);
    const k = m.u16(u32(m.u32(u32(tag + 4)) + 4)), last = n - k;
    const call = (regs, f, ecx, ...a) => withRegs(R, regs, () => at(R, u32(S - 4 - 4 * a.length), f, ecx, ...a));
    call({ ebp: 0, esi: n, edi: from }, 0x0097ac50, A, t);
    m.w32(STATE, 0);
    call({ ebx: tag, ebp: 0, esi: n, edi: from }, 0x0097ac50, B2, tag);
    m.w8(STATE, 1);
    m.w32(u32(E + 8), last);
    const regs = { ebx: k, ebp: 0, esi: last, edi: from };
    call(regs, 0x0097c030, A, 0xffffffff);
    call(regs, 0x0097c030, B2, 0xffffffff);
    let i = from, found = false;
    m.w32(u32(E + 0xc), i);
    while (i <= last) {
      const b = m.u32(u32(m.u32(u32(B2 + 4)) + 8));
      const a = u32(m.u32(u32(m.u32(u32(A + 4)) + 8)) + 2 * i);
      const sb = m.u16(u32(b + 2 * k)), sa = m.u16(u32(a + 2 * k));
      m.w16(u32(a + 2 * k), 0);
      m.w16(u32(E + 4), sb);
      m.w16(u32(b + 2 * k), 0);
      m.w32(u32(S - 4), b); m.w32(u32(S - 8), a); m.w32(u32(S - 0xc), 0x0097c467);
      found = CRT.wcscoll(m, a, b) === 0;
      m.w16(u32(a + 2 * k), sa);
      m.w16(u32(b + 2 * k), sb);
      if (found) break;
      m.w32(u32(E + 0xc), ++i);
    }
    // both destructors, written out (0097acb0): the copies have no buffer
    for (const [x, state] of [[B2, 0], [A, 0xffffffff]]) {
      if (state === 0) m.w8(STATE, 0); else m.w32(STATE, state);
      const node = m.u32(u32(x + 4)), c = m.u16(node);
      m.w32(x, 0x00ab534c);
      if (c >= 0xffff) continue;
      m.w16(node, c - 1);
      if (c === 1) call({ ebx: regs.ebx }, 0x0047f480, node, 1);
    }
    if (teb) m.w32(TEB, m.u32(u32(E - 0xc)));
    return found ? u32(i) : 0xffffffff;
  }

  // 0097c380 (STRING; tag STRING, from, exact): the first position from
  // `from` where the tag's text is (wcscoll of the tag's length, the two
  // texts cut there by a 0 put in and taken out again); -1 when none. With
  // exact = 0 it compares copies in capital letters (inexact, above). The
  // loop keeps its index in the `exact` slot and the tag's saved unit in
  // the low half of the `from` slot, as the original does.
  def(0x0097c380, 3, 'u32', (R, t, tag, from, exact) => {
    const m = R.m;
    const E = R.sp;
    const n = m.u16(u32(m.u32(u32(t + 4)) + 4));
    let i = from | 0;
    if (i < 0 && i >= n) return 0xffffffff;
    if ((exact & 0xff) === 0) return inexact(R, t, tag, i, n);
    const k = m.u16(u32(m.u32(u32(tag + 4)) + 4));
    const last = n - k;
    // its frame: dead bytes of it get into a round's entry later
    m.w32(u32(E - 4), 0xffffffff); m.w32(u32(E - 8), 0x00a88470);
    if (m.segments.some(g => g.base === 0x0efe0000)) m.w32(u32(E - 0xc), m.u32(0x0efe0000));
    ['ebp', 'esi', 'edi', 'ebx'].forEach((r, j) => saveReg(R, u32(E - 0x30 - 4 * j), r));
    m.w32(u32(E + 0xc), i);
    for (; i <= last; i++) {
      const b = m.u32(u32(m.u32(u32(tag + 4)) + 8));
      const a = u32(m.u32(u32(m.u32(u32(t + 4)) + 8)) + 2 * i);
      const sb = m.u16(u32(b + 2 * k)), sa = m.u16(u32(a + 2 * k));
      m.w16(u32(a + 2 * k), 0);
      m.w16(u32(E + 8), sb);
      m.w16(u32(b + 2 * k), 0);
      m.w32(u32(E - 0x40), b); m.w32(u32(E - 0x44), a); m.w32(u32(E - 0x48), 0x0097c6b8);
      const r = CRT.wcscoll(m, a, b);
      m.w16(u32(a + 2 * k), sa);
      m.w16(u32(b + 2 * k), sb);
      if (r === 0) return u32(i);
      m.w32(u32(E + 0xc), i + 1);
    }
    return 0xffffffff;
  });
  // 00796d00 (thiscall): 1 when the text at +0x10 is shorter than 2, else
  // whether the static STRING at 00d551a0 (made once from the text at
  // 00aefd40; atexit) is in the text at +0xc (0097c380, exact). al only.
  def(0x00796d00, 0, 'u8', (R, t) => {
    const m = R.m;
    const E = R.sp;
    if ((m.u8(0x00d551ac) & 1) === 0) {
      m.w32(0x00d551ac, m.u32(0x00d551ac) | 1);
      at(R, u32(E - 0x18), 0x0097cd70, 0x00d551a0, 0x00aefd40);
      m.u32(0x00f94ea8);                    // 00a40140 atexit: the stand-in of game-util.js
    }
    m.w32(u32(E - 4), 0xffffffff); m.w32(u32(E - 8), 0x00a77a3e);
    if (m.segments.some(g => g.base === 0x0efe0000)) m.w32(u32(E - 0xc), m.u32(0x0efe0000));
    saveReg(R, u32(E - 0x10), 'esi');
    if (m.u16(u32(m.u32(u32(t + 0x10)) + 4)) < 2) return 1;
    return u32(at(R, u32(E - 0x20), 0x0097c380, u32(t + 0xc), 0x00d551a0, 0, 1)) !== 0xffffffff ? 1 : 0;
  });
  // 00732280 (thiscall: person, kind, flag, random source or 0 for the game's
  // at 00eee510): a club for the person. With a person: its two values for
  // the kind (0075ba10 index base, 0075ba40 level); when the level is under
  // 15 and random_below(level) is 0, the person's first three teams
  // (+0x94, byte count +0x9c; 00721ad0) may give a better level, whose club
  // then replaces the person (its arguments' slot too). Then:
  //   flag 0, level over 10: the best of three random picks around the base
  //     (by the i16 at +0x1c; kind 0xf skips those 00796d00 says yes to);
  //   flag 0 otherwise: a random entry of the list;
  //   flag set: as many picks as the level allows (40 / 30 / 20 halved
  //     under 300, 3 under 100) when the level is over 75; else from the
  //     team's records (the list at this +0x2c; up to 40 tries) or a
  //     random entry.
  // The list: [00d54f04] for kind 0xf (and others), [00d54f08] for 0x10,
  // [00d54f0c] for 0x11; its object [list] has the count at +8 and its
  // vf +0x24. Every call is entered at E-0x30 (one argument) or E-0x2c.
  // The loop counters live in the argument slots (flag: dword counter or
  // byte), and the team-index loop reads the dword at E-8 whose low byte it
  // keeps (00493370 uses the low byte only).
  def(0x00732280, 4, 'u32', B.keepRegs((R, t, person, kind, flag, src) => {
    const m = R.m;
    const E = R.sp;
    const S1 = u32(E - 0x30), S0 = u32(E - 0x2c);
    const L_LIST = u32(E - 0x18), L_BEST = u32(E - 0x10), L_BASE = u32(E - 0xc), L_I = u32(E - 8);
    const L_LEVEL = u32(E - 0x14);
    const A_PERSON = u32(E + 4), A_FLAG = u32(E + 0xc), A_SRC = u32(E + 0x10);
    ['ebx', 'ebp', 'esi', 'edi'].forEach((r, j) => saveReg(R, u32(E - 0x1c - 4 * j), r));
    m.w32(u32(E - 4), t);
    m.w32(L_BEST, 0); m.w32(L_BASE, 0xffffffff); m.w32(L_LEVEL, 0);
    if (u32(src) === 0) m.w32(A_SRC, RNG);
    const k = kind | 0;
    m.w32(L_LIST, m.u32(k === 0x10 ? 0x00d54f08 : k === 0x11 ? 0x00d54f0c : 0x00d54f04));
    const rnd = n => u32(at(R, S1, RANDOM_BELOW, m.u32(A_SRC), n)) | 0;
    const item = (o, i) => u32(vat(R, S1, o, 0x24, i));
    // the list entry at index i, or 0 past the count
    const pick = i => {
      const o = m.u32(m.u32(L_LIST));
      if ((i | 0) >= (m.i32(u32(o + 8)))) return 0;
      return item(o, i);
    };
    let p = u32(person);
    const g = R.regs = Object.assign({}, R.regs);
    g.ebp = p;
    if (p !== 0) {
      g.esi = k;
      m.w32(L_BASE, at(R, S1, 0x0075ba10, p, k));
      const lv = u32(at(R, S1, 0x0075ba40, p, k)) | 0;
      m.w32(L_LEVEL, lv);
      if (lv < 0xf && u32(at(R, S1, RANDOM_BELOW, RNG, lv)) === 0) {
        let edi = lv, esi = 0, bl = 0;
        m.w8(L_I, 0);
        while (edi < 0xf) {
          if (bl < m.u8(u32(p + 0x9c))) {
            const e = item(u32(p + 0x94), m.u32(L_I));
            if (e !== 0) {
              esi = u32(at(R, S0, 0x00721ad0, e));
              if (esi !== 0 && esi !== p) edi = u32(at(R, S1, 0x0075ba40, esi, k)) | 0;
            }
          }
          bl = (bl + 1) & 0xff;
          m.w8(L_I, bl);
          if (bl >= 3) break;
        }
        if (esi !== 0 && edi > (m.i32(L_LEVEL))) {
          p = esi;
          m.w32(A_PERSON, p);
          m.w32(L_LEVEL, edi);
          m.w32(L_BASE, at(R, S1, 0x0075ba10, p, k));
        }
      }
    }
    // best of n picks around the base, by the i16 at +0x1c
    const bestOf = (n, counterDword) => {
      const ebp = m.u32(m.u8(A_FLAG) === 0 ? L_LIST : L_LEVEL);
      let bx = -1;
      g.ebp = ebp; g.ebx = 0xffffffff;
      for (let c = n; c > 0; c--) {
        if (counterDword) m.w32(A_FLAG, c);
        const i = u32(rnd(m.i32(L_LEVEL)) + m.u32(L_BASE)) | 0;
        const o = m.u32(m.u32(L_LIST));
        g.esi = u32(i);
        if (i >= m.i32(u32(o + 8))) continue;
        const e = g.edi = item(o, i);
        if (e === 0 || m.i16(u32(e + 0x1c)) <= bx) continue;
        if (k === 0xf && (withRegs(R, { ebx: u32(0xffff0000 | (bx & 0xffff)), esi: u32(i), edi: e, ebp }, () => at(R, S0, 0x00796d00, e)) & 0xff) !== 0) continue;
        bx = m.i16(u32(e + 0x1c));
        g.ebx = u32(0xffff0000 | (bx & 0xffff));
        m.w32(L_BEST, i);
      }
      if (counterDword) m.w32(A_FLAG, 0);
      return pick(m.u32(L_BEST));
    };
    const randomEntry = () => pick(rnd(m.i32(u32(m.u32(m.u32(L_LIST)) + 8))));
    const lv = m.i32(L_LEVEL);
    if ((m.u8(A_FLAG)) === 0) {
      if (lv <= 0xa) return randomEntry();
      return bestOf(3, true);
    }
    let n = k === 0xf ? 0x28 : k === 0x10 ? 0x1e : 0x14;
    if (lv < 0x64) n = 3;
    else if (lv < 0x12c) n = (n / 2) | 0;
    if (lv > 0x4b) {
      if (n > 0) return bestOf(n, true);
      return pick(m.u32(L_BEST));
    }
    if (p === 0) return randomEntry();
    if (m.u8(u32(p + 0x9c)) === 0) return randomEntry();
    const teams = u32(p + 0x94);
    if (item(teams, 0) === 0) return randomEntry();
    const e0 = m.u8(u32(p + 0x9c)) !== 0 ? item(teams, 0) : 0;
    let edi = u32(at(R, S0, 0x00721ad0, e0));
    let found = false;
    if (edi !== 0) {
      const esi = u32(at(R, S1, 0x0075ba40, edi, k)) | 0;
      if (esi >= rnd(0x14) + 0xf) found = true;
    }
    if (!found) {
      m.w8(A_FLAG, 0);
      for (let c = 0; ;) {
        const rec = m.u32(u32(t + 0x2c));
        const r = rnd(m.u32(u32(m.u32(rec) + 8)));
        let esi;
        if (r === -1) esi = 0;
        else if (r < m.i32(u32(rec + 0x14))) esi = item(u32(rec + 0xc), r);
        else {
          const o = m.u32(rec);
          esi = r < m.i32(u32(o + 8)) ? item(o, r) : 0;
        }
        edi = esi;
        const a = m.u8(u32(esi + 0x9c)) !== 0 ? item(u32(esi + 0x94), 0) : 0;
        const b = m.u8(u32(m.u32(A_PERSON) + 0x9c)) !== 0 ? item(teams, 0) : 0;
        if (a === b && (u32(at(R, S1, 0x0075ba40, esi, k)) | 0) > 5) break;
        c = (c + 1) & 0xff;
        m.w8(A_FLAG, c);
        if (i8(c) >= 0x28) break;
      }
    }
    if ((u32(at(R, S1, 0x0075ba40, edi, k)) | 0) < 5) return randomEntry();
    const r = rnd(at(R, S1, 0x0075ba40, edi, k));
    const i = u32(r + u32(at(R, S1, 0x0075ba10, edi, k))) | 0;
    return pick(i);
  }));

  const api = { PORTS: P, SPEC };
  if (node && module.exports) module.exports = api;
  else root.CMGameMatchday = api;
})(this);
