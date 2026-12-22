// W2-H1: slot-4 broadcast handlers, part one (docs/game-day.md, W2-H1
// section), ported from cm0304.exe 4.1.5 by its disassembly, in the order
// the time broadcast (009961c0) reaches them after DATABASE (007313d0,
// game-day-db.js).
//
//   005e06f0  EDIT_SESSION_MANAGER slot 4 (whole)
//   007afe50  RULE_GROUP_MANAGER slot 4 (outer dispatch only: its body,
//             007d1f00 and 007a8f30, is the rules subsystem)
//   0061cbe0  MATCHDAY_MANAGER slot 4 (outer dispatch only: 0061bf10 is
//             W2-MD1's, 0061c970 W1's)
//   then every later slot-4 handler: whole where its time-message body
//   is only calls (TEAM_CONTAINER_RECORD, MORALE, REGENERATION,
//   FOG_OF_WAR, INJURY, SCOUT, TRAINING, AWOL, FINE, AWARD, PERSON_RECORD,
//   OFFICIAL, SIMULATED_STATS), up to the body where the body is a
//   subsystem (HUMAN_NON_PLAYER, NEWS, CONTRACT, SHORTLIST, TRANSFER,
//   FINANCE, MANAGER_MANAGER, MEDIA, DISPUTE: the body throws `0x<addr>
//   not ported`)
//   00435a40, 00435810, 00435a60, 00434fe0  small getters they call
//
// The broadcast order (the process list at 00eee4fc, save 222): DATABASE,
// EDIT_SESSION_MANAGER, RULE_GROUP_MANAGER, HUMAN_NON_PLAYER_MANAGER,
// NEWS, CONTRACT, SHORTLIST, MATCHDAY, TRANSFER, FINANCE, MANAGER_MANAGER,
// MEDIA, TEAM_CONTAINER_RECORD, MORALE, REGENERATION, FOG_OF_WAR, INJURY,
// SCOUT, TRAINING, AWOL, FINE, AWARD, PERSON_RECORD, OFFICIAL, DISPUTE,
// SIMULATED_STATS (the others have the shared slot-4 stub 0045fb70).
//
// Conventions as in game-day-lp.js / game-day-db.js: a port is fn(R, ecx,
// ...stack arguments); E is its entry esp (R.sp when called, the return
// address slot); callees are entered at the original's esp for the call
// (`at` / `vat` of game-rules-base.js); the callee-saved registers each
// callee gets are set in the register shadow R.regs as the original holds
// them, and this function's own saves are written from it. Branches the
// day of save 222 does not take are ported from the disassembly and marked
// "untested".
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const B = node ? require('./game-rules-base.js') : root.CMGameRulesBase;
  const { at, vat, withRegs, saveReg } = B;

  const u32 = v => v >>> 0;
  const i16 = v => (v << 16) >> 16;
  const lo = (eax, al) => u32((eax & ~0xff) | (al & 0xff));

  const P = {};
  const SPEC = {};
  function def(addr, args, ret, fn, extra) {
    P[addr] = fn;
    SPEC[addr] = Object.assign({ args, ret }, extra || {});
  }

  const TEB = 0x0efe0000;

  // a body not ported: stops the step there (w2s_steps.js reads the
  // address)
  const hx = a => u32(a).toString(16).padStart(8, '0');
  function body(addr, what) {
    throw new Error('0x' + hx(addr) + ' not ported (' + what + ')');
  }

  // an SEH record at E-0xc .. E-4 (state -1), linked into fs:[0] when the
  // thread block is mapped; the returned function unlinks it (as
  // game-day-lp.js)
  function seh(R, E, handler) {
    const m = R.m;
    m.w32(u32(E - 4), 0xffffffff);
    m.w32(u32(E - 8), handler);
    if (!m.segments.some(g => g.base === TEB)) return () => {};
    m.w32(u32(E - 0xc), m.u32(TEB));
    m.w32(TEB, u32(E - 0xc));
    return () => m.w32(TEB, m.u32(u32(E - 0xc)));
  }

  // 00435a40 (thiscall): al = byte +0x116; the rest of eax is the caller's
  // (the caller merges it)
  def(0x00435a40, 0, 'u8', (R, s) => R.m.u8(u32(s + 0x116)));

  // 005e06f0 statics: two registry values (009824d0) kept on first use
  const ES_ONCE_A = 0x00d5158c, ES_LIST = 0x00d51588;   // guard bit 0; key byte 00d0d30d
  const ES_ONCE_B = 0x00d51584, ES_OBJ_B = 0x00d51580;  // guard bit 0; key byte 00d0d309
  const KEY_LIST = 0x00d0d30d, KEY_OBJ = 0x00d0d309;

  // 005e06f0 (thiscall on EDIT_SESSION_MANAGER; a, msg; ret 8): slot 4.
  //   a == 2 (the first period's broadcast (2, 0)): the registry value of
  //     key 00d0d30d is kept in 00d51588 on first use (guard 00d5158c). For
  //     each entry of its list (container at +8, count +0x10): the entry's
  //     list +0x50 is walked from the back (count +0x58); an element whose
  //     vf +0x1c says so is closed (00d51580 kept from key 00d0d309 on
  //     first use; with this+8 set: 0076f010(x, 0) on x+4, vf2(0),
  //     0076ecb0(x) on x+4; else vf2(1) and, when x+4, 0076f010(x, 1));
  //     then +0x50 vf6(1, 1). Then the list +0x60 (count +0x68) is walked
  //     for kinds 0..5: an element whose 00796b60 is the kind (any for 5)
  //     gets vf2(1) and the list vf3(0, i, 1); then +0x60 vf6(1, 1).
  //   a == 0 (the time message): each element of this's list +0xc (count
  //     +0x14) gets vf2(1), then the list vf6(1, 1).
  //   Both call 00435a40 on the registry value of key 00d0d309 before and
  //   after (only its eax is left).
  //   Other a: returns a.
  // Frame: SEH at E-0xc .. E-4 (handler 00a6264c), this at E-0x14, the
  // object of key 00d0d309 at E-0x10 (a == 2), the entry index at E-0x18;
  // saved ebx, ebp, esi, edi at E-0x1c .. E-0x28. With a == 2 the current
  // entry is stored over the argument a at E+4.
  def(0x005e06f0, 2, 'u32', (R, s, a) => {
    const m = R.m;
    const E = R.sp;
    if (u32(a) !== 2 && u32(a) !== 0) return u32(a);   // untested: only 2 and 0 come
    const done = seh(R, E, 0x00a6264c);
    try {
      saveReg(R, u32(E - 0x1c), 'ebx');
      saveReg(R, u32(E - 0x20), 'ebp');
      saveReg(R, u32(E - 0x24), 'esi');
      saveReg(R, u32(E - 0x28), 'edi');
      const r0 = R.regs || {};
      m.w32(u32(E - 0x14), u32(s));
      const C1 = u32(E - 0x30), C0 = u32(E - 0x2c), C2 = u32(E - 0x34), C3 = u32(E - 0x38);
      const reg = (v, f) => withRegs(R, v, f);
      let eax;
      if (u32(a) === 2) {
        if ((m.u8(ES_ONCE_A) & 1) === 0) {
          m.w32(ES_ONCE_A, m.u32(ES_ONCE_A) | 1);
          m.w32(u32(E - 4), 0);
          const v = reg({ ebx: u32(s) }, () => at(R, C1, 0x009824d0, null, m.u8(KEY_LIST)));
          m.w32(ES_LIST, u32(v));
          m.w32(u32(E - 4), 0xffffffff);
        }
        const obj = u32(reg({ ebx: u32(s) }, () => at(R, C1, 0x009824d0, null, m.u8(KEY_OBJ))));
        m.w32(u32(E - 0x10), obj);
        reg({ ebx: u32(s), esi: obj }, () => at(R, C0, 0x00435a40, obj));
        eax = m.u32(ES_LIST);
        m.w32(u32(E - 0x18), 0);
        // registers at the top of the entry loop (005e0790): ebx, ebp, edi
        // as the previous entry left them
        let rb = u32(s), rp = r0.ebp, rd = r0.edi;
        if (i16(m.u16(u32(eax + 0x10))) > 0) {
          let k = 0;
          do {
            const lst = m.u32(ES_LIST);
            const ent = u32(reg({ ebx: rb, ebp: rp, esi: obj, edi: rd }, () => vat(R, C1, u32(lst + 8), 0x24, u32(k))));
            m.w32(u32(E + 4), ent);
            let idx = u32(m.u16(u32(ent + 0x58)) - 1);
            const list50 = u32(ent + 0x50);
            let esi = obj;
            while (i16(idx) >= 0) {
              const x = u32(reg({ ebx: list50, ebp: ent, esi, edi: idx }, () => vat(R, C1, list50, 0x24, idx)));
              esi = x;
              const rr = { ebx: list50, ebp: ent, esi: x, edi: idx };
              const yes = u32(reg(rr, () => vat(R, C0, x, 0x1c))) & 0xff;
              if (yes !== 0) {                              // untested: no element says so on save 222
                if ((m.u8(ES_ONCE_B) & 1) === 0) {
                  m.w32(ES_ONCE_B, m.u32(ES_ONCE_B) | 1);
                  m.w32(u32(E - 4), 1);
                  const v = reg(rr, () => at(R, C1, 0x009824d0, null, m.u8(KEY_OBJ)));
                  m.w32(ES_OBJ_B, u32(v));
                  m.w32(u32(E - 4), 0xffffffff);
                }
                if (m.u8(u32(m.u32(u32(E - 0x14)) + 8)) !== 0) {
                  reg(rr, () => at(R, C2, 0x0076f010, m.u32(u32(x + 4)), x, 0));
                  reg(rr, () => vat(R, C1, x, 8, 0));
                  reg(rr, () => at(R, C1, 0x0076ecb0, m.u32(u32(x + 4)), x));
                } else {
                  reg(rr, () => vat(R, C1, x, 8, 1));
                  const o = m.u32(u32(x + 4));
                  if (o !== 0) reg(rr, () => at(R, C2, 0x0076f010, o, x, 1));
                }
              }
              idx = u32(idx - 1);
            }
            reg({ ebx: list50, ebp: ent, esi, edi: idx }, () => vat(R, C2, list50, 0x18, 1, 1));
            // kinds 0 .. 5 over the list +0x60 (bl is the kind)
            const list60 = u32(ent + 0x60);
            let ebp = 0, edi = ent;
            for (let bl = 0; bl <= 5; bl++) {
              const ebx = u32((list50 & ~0xff) | bl);
              ebp = 0;
              edi = ent;
              if (i16(m.u16(u32(ent + 0x68))) <= 0) continue;
              edi = list60;
              do {
                const y = u32(reg({ ebx, ebp, esi, edi }, () => vat(R, C1, list60, 0x24, ebp)));
                esi = y;
                if (y !== 0) {
                  const kind = u32(reg({ ebx, ebp, esi, edi }, () => at(R, C0, 0x00796b60, y))) & 0xff;
                  if (kind === bl || bl === 5) {
                    reg({ ebx, ebp, esi, edi }, () => vat(R, C1, y, 8, 1));
                    reg({ ebx, ebp, esi, edi }, () => vat(R, C3, list60, 0xc, 0, ebp, 1));
                  }
                }
                ebp = u32(ebp + 1);
              } while (i16(ebp) < i16(m.u16(u32(ent + 0x68))));
            }
            rb = u32((list50 & ~0xff) | 6);
            rp = ebp;
            rd = edi;
            reg({ ebx: rb, ebp: rp, esi, edi: rd }, () => vat(R, C2, list60, 0x18, 1, 1));
            k = u32(m.u32(u32(E - 0x18)) + 1);
            eax = m.u32(ES_LIST);
            m.w32(u32(E - 0x18), k);
          } while (i16(k) < i16(m.u16(u32(eax + 0x10))));
        }
        const al = u32(reg({ ebx: u32(s), esi: obj }, () => at(R, C0, 0x00435a40, obj))) & 0xff;
        return u32((eax & ~0xff) | al);
      }
      // a == 0
      const obj = u32(reg({ ebx: u32(s) }, () => at(R, C1, 0x009824d0, null, m.u8(KEY_OBJ))));
      reg({ ebx: u32(s), ebp: obj }, () => at(R, C0, 0x00435a40, obj));
      const lc = u32(s + 0xc);
      for (let i = 0; i16(i) < i16(m.u16(u32(s + 0x14))); i++) {      // untested: the list is empty
        const z = u32(reg({ ebx: u32(s), ebp: obj, esi: i, edi: lc }, () => vat(R, C1, lc, 0x24, i)));
        reg({ ebx: u32(s), ebp: obj, esi: i, edi: lc }, () => vat(R, C1, z, 8, 1));
      }
      eax = u32(reg({ ebx: u32(s), ebp: obj }, () => vat(R, C2, lc, 0x18, 1, 1)));
      const al = u32(reg({ ebx: u32(s), ebp: obj }, () => at(R, C0, 0x00435a40, obj))) & 0xff;
      void r0;
      return u32((eax & ~0xff) | al);
    } finally {
      done();
    }
  });

  // 007afe50 (thiscall on RULE_GROUP_MANAGER; a, msg; ret 8): slot 4, the
  // outer dispatch only. With a == 0: 009824d0 (key 00d0d309, result
  // unused), 007d1f00 on +8 (the rules' daily work), then for each rule
  // group k < byte +0x14 (signed) of the list +0xc (vf9): 007a8f30 on it
  // (the change-of-season-day check, 2.4 KB, not ported here). The group
  // index is kept in the low byte of the argument slot a (E+4). eax is a
  // when a != 0, else byte +0x14 over the last callee's eax.
  // Frame: saved edi at E-4, ebx at E-8, esi at E-0xc (loop).
  def(0x007afe50, 2, 'u32', (R, s, a) => {
    const m = R.m;
    const E = R.sp;
    saveReg(R, u32(E - 4), 'edi');
    if (u32(a) !== 0) return u32(a);                    // the first period's (2, 0)
    saveReg(R, u32(E - 8), 'ebx');
    withRegs(R, { edi: u32(s) }, () => at(R, u32(E - 0x10), 0x009824d0, null, m.u8(KEY_OBJ)));
    let eax = u32(withRegs(R, { edi: u32(s) }, () => at(R, u32(E - 0xc), 0x007d1f00, m.u32(u32(s + 8)))));
    const rb = R.regs && R.regs.ebx != null ? R.regs.ebx & ~0xff : null;
    m.w8(u32(E + 4), 0);
    let n = m.u8(u32(s + 0x14));
    eax = u32((eax & ~0xff) | n);
    if (((n << 24) >> 24) <= 0) return eax;             // untested: there are groups
    saveReg(R, u32(E - 0xc), 'esi');
    const lst = u32(s + 0xc);
    let bl = 0;
    do {
      const k = m.u32(u32(E + 4));
      const ebx = rb === null ? null : u32(rb | bl);
      const g = u32(withRegs(R, { ebx, esi: lst, edi: u32(s) }, () => vat(R, u32(E - 0x14), lst, 0x24, k)));
      eax = u32(withRegs(R, { ebx, esi: lst, edi: u32(s) }, () => at(R, u32(E - 0x10), 0x007a8f30, g)));
      n = m.u8(u32(s + 0x14));
      eax = u32((eax & ~0xff) | n);
      bl = (bl + 1) & 0xff;
      m.w8(u32(E + 4), bl);
    } while (((bl << 24) >> 24) < ((n << 24) >> 24));
    return eax;
  });

  // 00435810 (thiscall): al = byte +0x10a; the rest of eax is the caller's
  def(0x00435810, 0, 'u8', (R, s) => R.m.u8(u32(s + 0x10a)));

  const MD_ONCE = 0x00d5190c, MD_OBJ = 0x00d51908;     // guard bit 0; key byte 00d0d309

  // 0061cbe0 (thiscall on MATCHDAY_MANAGER; a, msg; ret 8): slot 4, the
  // outer dispatch only. The registry value of key 00d0d309 is kept in
  // 00d51908 on first use (guard 00d5190c). With a == 0 and its 00435810
  // clear: 0061bf10 (W2-MD1, game-day-md1.js) and 0061c970 (the match
  // day's set-up, game-load.js), eax from the latter. Otherwise eax is a,
  // or with a == 0, 00435810's byte over 0.
  // Frame: SEH at E-0xc .. E-4 (handler 00a6822e), the caller's esi at
  // E-0x10.
  def(0x0061cbe0, 2, 'u32', (R, s, a) => {
    const m = R.m;
    const E = R.sp;
    const done = seh(R, E, 0x00a6822e);
    try {
      saveReg(R, u32(E - 0x10), 'esi');
      if ((m.u8(MD_ONCE) & 1) === 0) {
        m.w32(MD_ONCE, m.u32(MD_ONCE) | 1);
        m.w32(u32(E - 4), 0);
        const v = withRegs(R, { esi: u32(s) }, () => at(R, u32(E - 0x18), 0x009824d0, null, m.u8(KEY_OBJ)));
        m.w32(MD_OBJ, u32(v));
        m.w32(u32(E - 4), 0xffffffff);
      }
      if (u32(a) !== 0) return u32(a);
      const b = u32(withRegs(R, { esi: u32(s) }, () => at(R, u32(E - 0x14), 0x00435810, m.u32(MD_OBJ)))) & 0xff;
      if (b !== 0) return b;                                // untested: the flag is clear all day
      withRegs(R, { esi: u32(s) }, () => at(R, u32(E - 0x14), 0x0061bf10, u32(s)));
      return u32(withRegs(R, { esi: u32(s) }, () => at(R, u32(E - 0x14), 0x0061c970, u32(s))));
    } finally {
      done();
    }
  });

  // 0097f380 (thiscall on a MESSAGE; dst, n, got; ret 0xc; vf5, reached
  // by 009746d0 from 009741b0): read up to n bytes at the position +0x1c of
  // the data (+0x14, after the header of +0x10 bytes; length +0x20), n cut
  // to what is left (signed). Nothing left: al = 0 over this. Otherwise
  // the bytes are copied, the position moves on, *got = n, al = 1 over
  // got. Saves edi, ebx, esi at E-4 .. E-0xc.
  def(0x0097f380, 3, 'u32', (R, s, dst, n, got) => {
    const m = R.m, E = R.sp;
    saveReg(R, u32(E - 4), 'edi');
    const pos = m.u32(u32(s + 0x1c));
    const left = (m.u32(u32(s + 0x20)) - pos) | 0;
    let k = n | 0;
    if (left < k) k = left;
    if (k === 0) return lo(s, 0);
    if (k < 0) return body(0x0097f39f, '0097f380: a negative count');   // untested
    saveReg(R, u32(E - 8), 'ebx');
    saveReg(R, u32(E - 0xc), 'esi');
    const src = u32(m.u32(u32(s + 0x14)) + m.u32(u32(s + 0x10)) + pos);
    for (let i = 0; i < k; i++) m.w8(u32(dst + i), m.u8(u32(src + i)));
    m.w32(u32(s + 0x1c), u32(pos + k));
    m.w32(u32(got), u32(k));
    return lo(got, 1);
  });

  // -- the handlers after RULE_GROUP_MANAGER, in broadcast order ------------
  //
  // Every slot-4 handler gets (2, 0) on the first period of a GAME pass and
  // (0, msg) on each period. Most do nothing unless a == 0, and their
  // time-message bodies are big subsystems (news, contracts, shortlist,
  // transfers, finance, media, disputes, staff): those are ported up to the
  // point where the body starts, and the body throws Unported naming its
  // first instruction (`0x<addr> not ported`), so the runner reports where
  // the next relay starts. Handlers whose body is only calls of other
  // functions are ported whole (an unported callee stops by itself).
  // eax: where a handler returns the caller's eax unchanged (it never sets
  // it), the port returns only what it knows (the broadcast ignores eax).

  const C = (R, sp, regs, addr, ecx, ...args) => withRegs(R, regs, () => at(R, u32(sp), addr, ecx, ...args));
  const DATE = 0x00d54f98, DAY = 0x00d54f9c, NEW_DAY = 0x00d54fb0;
  // the period word of the time message (009741b0 on msg into the
  // argument slot at E+4, pushed at E+4-0x..: entered at `sp`)
  // returns 009741b0's eax; the word is then at E+4
  function word(R, sp, regs, msg, E) {
    return u32(C(R, sp, regs, 0x009741b0, u32(msg), u32(E + 4)));
  }
  const at0 = (R, E) => R.m.u16(u32(E + 4)) === 0;
  // the registry value of key 00d0d309 with the error report when there
  // is none (981500(0, text, 0); untested: there always is one)
  function regObj(R, sp, regs, text) {
    const o = u32(C(R, sp, regs, 0x009824d0, null, R.m.u8(KEY_OBJ)));
    if (o === 0) C(R, u32(sp - 8), regs, 0x00981500, null, 0, text, 0);
    return o;
  }

  // 006074a0 HUMAN_NON_PLAYER_MANAGER (a, msg; ret 8): frame sub 0x28, ebp
  // saved at E-0x2c, this at E-0x1c. a != 0 returns a; the a == 0 body
  // (staff values at midnight, with random numbers) is not ported.
  def(0x006074a0, 2, 'u32', (R, s, a) => {
    saveReg(R, u32(R.sp - 0x2c), 'ebp');
    R.m.w32(u32(R.sp - 0x1c), u32(s));
    if (u32(a) !== 0) return u32(a);
    return body(0x006074b6, '006074a0: the time-message body');
  });

  // 0064b460 NEWS_MANAGER (a, msg; ret 8): this at E-8, esi saved at
  // E-0xc, the registry value (key 00d0d309) at E-4; returns when its
  // 006e02b0 is clear or a != 0. The a == 0 body is not ported.
  def(0x0064b460, 2, 'u32', (R, s, a) => {
    const E = R.sp;
    saveReg(R, u32(E - 0xc), 'esi');
    R.m.w32(u32(E - 8), u32(s));
    const o = regObj(R, E - 0x14, { esi: u32(s) }, 0x00bf6718);
    R.m.w32(u32(E - 4), o);
    if (o === 0) return 0;                                // untested
    const on = u32(C(R, E - 0x10, { esi: u32(s) }, 0x006e02b0, o)) & 0xff;
    if (on === 0) return lo(o, 0);                       // untested: the flag is set
    if (u32(a) !== 0) return u32(a);
    return body(0x0064b4b3, '0064b460: the time-message body');
  });

  // 005df060 CONTRACT_MANAGER (a, msg; ret 8): SEH (handler 00a62468);
  // ebx, ebp, esi saved at E-0x34 .. E-0x3c; the registry value (key
  // 00d0d309) at E-0x28 and a local date (1900, day 1) at E-0x20. a != 0 or
  // msg == 0 returns a. The body is not ported.
  def(0x005df060, 2, 'u32', (R, s, a, msg) => {
    const m = R.m, E = R.sp;
    const done = seh(R, E, 0x00a62468);
    try {
      saveReg(R, u32(E - 0x34), 'ebx');
      saveReg(R, u32(E - 0x38), 'ebp');
      saveReg(R, u32(E - 0x3c), 'esi');
      const o = u32(C(R, E - 0x44, { esi: u32(s) }, 0x009824d0, null, m.u8(KEY_OBJ)));
      m.w32(u32(E - 0x28), o);
      m.w32(u32(E - 0x20), 0x00ab53bc);
      m.w16(u32(E - 0x1c), 1);
      m.w16(u32(E - 0x1a), 0x76c);
      m.w32(u32(E - 4), 0);
      if (u32(a) !== 0 || u32(msg) === 0) return u32(a);  // msg == 0 untested
      return body(0x005df0c7, '005df060: the time-message body');
    } finally {
      done();
    }
  });

  // 006a3450 SHORTLIST_MAN and 0062c690 MEDIA_MANAGER (a, msg; ret 8): the
  // same dispatch: ecx pushed at E-4, esi saved at E-8; registry value (key
  // 00d0d309); returns when its 006e02b0 is clear, a != 0 or msg == 0.
  function shortDispatch(addr, bodyAt, rest) {
    def(addr, 2, 'u32', (R, s, a, msg) => {
      const E = R.sp;
      R.m.w32(u32(E - 4), u32(s));
      saveReg(R, u32(E - 8), 'esi');
      const o = regObj(R, E - 0x10, { esi: u32(s) }, 0x00bf6718);
      if (o === 0) return 0;                              // untested
      const on = u32(C(R, E - 0xc, { esi: u32(s) }, 0x006e02b0, o)) & 0xff;
      if (on === 0) return lo(o, 0);                     // untested
      if (u32(a) !== 0) return u32(a);
      if (u32(msg) === 0) return 0;                       // untested
      if (rest) return rest(R, u32(s), u32(msg), E);
      return body(bodyAt, hx(addr) + ': the time-message body');
    });
  }
  shortDispatch(0x006a3450, 0x006a3497);
  // 0062c6d7 (W2-MED): the message's time into the slot E-4 (009741b0, not
  // read again), the day's part of the persons' events, then of the clubs'
  shortDispatch(0x0062c690, 0x0062c6d7, (R, s, msg, E) => {
    const r = { esi: s };
    C(R, E - 0x10, r, 0x009741b0, msg, u32(E - 4));
    r.eax = u32(C(R, E - 0xc, r, 0x0062bd30, s));
    return u32(C(R, E - 0xc, r, 0x00628080, s));
  });

  // 006dc310 TRANSFER_MANAGER (a, msg; ret 8): ecx slot E-4 cleared, ebx
  // and edi saved at E-8, E-0xc. a == 1 (a transfer message: 00741360 and
  // 006ca5b0) is not ported (untested); other a != 0 return a; the a == 0
  // body is not ported.
  def(0x006dc310, 2, 'u32', (R, s, a) => {
    const E = R.sp;
    saveReg(R, u32(E - 8), 'ebx');
    saveReg(R, u32(E - 0xc), 'edi');
    R.m.w32(u32(E - 4), 0);
    if (u32(a) === 1) return body(0x006dc51a, '006dc310: the a == 1 message');
    if (u32(a) !== 0) return u32(a);
    return body(0x006dc327, '006dc310: the time-message body');
  });

  // 005e5a80 FINANCE_MANAGER (a, msg; ret 8): SEH (handler 00a62b38); esi,
  // edi saved at E-0x28, E-0x2c; a local list object at E-0x1c (vftable
  // 00bec2b0, data E-0x18, E-0x14, E-0x10 cleared). Without +0x14 it
  // returns; without +0x10 or with its 006e02b0 clear the local is
  // destroyed (005c9ec0, untested); a != 0 resets the local (its data is
  // null, nothing freed: vftables 00bec2b0, 00bec284). The a == 0 body is
  // not ported.
  def(0x005e5a80, 2, 'u32', (R, s, a) => {
    const m = R.m, E = R.sp;
    const done = seh(R, E, 0x00a62b38);
    try {
      saveReg(R, u32(E - 0x28), 'esi');
      saveReg(R, u32(E - 0x2c), 'edi');
      m.w32(u32(E - 0x18), 0);
      m.w32(u32(E - 0x14), 0);
      m.w32(u32(E - 0x1c), 0x00bec2b0);
      m.w32(u32(E - 0x10), 0);
      m.w32(u32(E - 4), 0);
      if (m.u32(u32(s + 0x14)) === 0) return 0;           // untested
      const o = m.u32(u32(s + 0x10));
      const on = o === 0 ? 0 : u32(C(R, E - 0x30, { esi: 0, edi: u32(s) }, 0x006e02b0, o)) & 0xff;
      if (on === 0) {                                     // untested
        return u32(C(R, E - 0x30, { esi: 0, edi: u32(s) }, 0x005c9ec0, u32(E - 0x1c)));
      }
      if (u32(a) !== 0) {
        if (m.u32(u32(E - 0x18)) !== 0) return body(0x005e5d85, '005e5a80: freeing the local list');
        m.w32(u32(E - 0x1c), 0x00bec2b0);
        m.w32(u32(E - 0x14), 0);
        m.w32(u32(E - 0x10), 0);
        m.w32(u32(E - 0x1c), 0x00bec284);
        return 0;
      }
      return body(0x005e5ae1, '005e5a80: the time-message body');
    } finally {
      done();
    }
  });

  // 00615b30 MANAGER_MANAGER (a, msg; ret 8): esi saved at E-4; returns
  // without +0x1c, when its 006e02b0 is clear or a != 0 (eax: the caller's
  // when +0x1c is null, not modelled: 0). The a == 0 body is not ported.
  def(0x00615b30, 2, 'u32', (R, s, a) => {
    const E = R.sp;
    saveReg(R, u32(E - 4), 'esi');
    const o = R.m.u32(u32(s + 0x1c));
    if (o === 0) return 0;                                // untested
    const on = u32(C(R, E - 8, { esi: u32(s) }, 0x006e02b0, o)) & 0xff;
    if (on === 0) return on;                              // untested
    if (u32(a) !== 0) return u32(a);
    return body(0x00615b57, '00615b30: the time-message body');
  });

  // 006aae20 TEAM_CONTAINER_RECORD_MANAGER (a, msg; ret 8): esi, edi saved
  // at E-4, E-8; registry value (key 00d0d309); when its 006e02b0 is set and
  // a == 0: 00435a40, 006a9f20 (this), 00435a40.
  def(0x006aae20, 2, 'u32', (R, s, a) => {
    const E = R.sp;
    saveReg(R, u32(E - 4), 'esi');
    saveReg(R, u32(E - 8), 'edi');
    const o = regObj(R, E - 0x10, { edi: u32(s) }, 0x00bf6718);
    if (o === 0) return 0;                                // untested
    const rg = { esi: o, edi: u32(s) };
    const on = u32(C(R, E - 0xc, rg, 0x006e02b0, o)) & 0xff;
    if (on === 0) return lo(o, 0);                       // untested
    if (u32(a) !== 0) return u32(a);
    C(R, E - 0xc, rg, 0x00435a40, o);
    const r = u32(C(R, E - 0xc, rg, 0x006a9f20, u32(s)));
    return lo(r, C(R, E - 0xc, rg, 0x00435a40, o));
  });

  // 00648940 MORALE_MANAGER (a, msg; ret 8): esi saved at E-4; registry
  // value by 00435a80; when its 006e02b0 is set and a == 0: the period word
  // of msg; at 0 (midnight) 006336b0 and 00633730; then 00645440,
  // 00644440, 00639580 (all on this).
  def(0x00648940, 2, 'u32', (R, s, a, msg) => {
    const E = R.sp;
    saveReg(R, u32(E - 4), 'esi');
    const rg = { esi: u32(s) };
    const o = u32(C(R, E - 8, rg, 0x00435a80, u32(s)));
    if (o === 0) { C(R, E - 0x14, rg, 0x00981500, null, 0, 0x00bf6718, 0); return 0; }   // untested
    const on = u32(C(R, E - 8, rg, 0x006e02b0, o)) & 0xff;
    if (on === 0) return lo(o, 0);                       // untested
    if (u32(a) !== 0) return u32(a);
    word(R, E - 0xc, rg, msg, E);
    if (at0(R, E)) {
      C(R, E - 8, rg, 0x006336b0, u32(s));
      C(R, E - 8, rg, 0x00633730, u32(s));
    }
    C(R, E - 8, rg, 0x00645440, u32(s));
    C(R, E - 8, rg, 0x00644440, u32(s));
    return u32(C(R, E - 8, rg, 0x00639580, u32(s)));
  });

  // 0066d130 REGENERATION_MANAGER (a, msg; ret 8): frame sub 0x14 (E-0x14
  // cleared), edi saved at E-0x18, esi at E-0x1c. With a == 0, the new-day
  // flag 00d54fb0 and the period word 0: registry value (key 00d0d309) o;
  // 00664bf0, 0066ba30, 0066cf90, 00664a20 (each on this with the game
  // date, o's 00435a40 between); then when 00660260(date) is set, or the
  // date one day on (00995c20 into E-0xc, copied to a short date at
  // E-0x14) passes 0058ea80: 00668060 between two 00435a40.
  def(0x0066d130, 2, 'u32', (R, s, a, msg) => {
    const m = R.m, E = R.sp;
    m.w32(u32(E - 0x14), 0);
    saveReg(R, u32(E - 0x18), 'edi');
    if (u32(a) !== 0) return u32(a);
    const f = m.u8(NEW_DAY);
    if (f === 0) return 0;
    const w = word(R, E - 0x20, { edi: u32(s) }, msg, E);
    if (!at0(R, E)) return w;
    saveReg(R, u32(E - 0x1c), 'esi');
    const o = u32(C(R, E - 0x24, { edi: u32(s) }, 0x009824d0, null, m.u8(KEY_OBJ)));
    const rg = { esi: o, edi: u32(s) };
    C(R, E - 0x20, rg, 0x00435a40, o);
    C(R, E - 0x24, rg, 0x00664bf0, u32(s), DATE);
    C(R, E - 0x20, rg, 0x00435a40, o);
    C(R, E - 0x24, rg, 0x0066ba30, u32(s), DATE);
    C(R, E - 0x20, rg, 0x00435a40, o);
    C(R, E - 0x24, rg, 0x0066cf90, u32(s), DATE);
    C(R, E - 0x20, rg, 0x00435a40, o);
    C(R, E - 0x24, rg, 0x00664a20, u32(s), DATE);
    C(R, E - 0x20, rg, 0x00435a40, o);
    let yes = u32(C(R, E - 0x24, rg, 0x00660260, u32(s), DATE)) & 0xff;
    if (yes === 0) {
      const d = u32(C(R, E - 0x28, rg, 0x00995c20, 0x00d54fa4, u32(E - 0xc), 1));
      m.w16(u32(E - 0x10), m.u16(u32(d + 4)));
      m.w32(u32(E - 0x14), 0x00ab53bc);
      m.w16(u32(E - 0xe), m.u16(u32(d + 6)));
      yes = u32(C(R, E - 0x24, rg, 0x0058ea80, DATE, u32(E - 0x14))) & 0xff;
      if (yes === 0) return yes;
    }
    C(R, E - 0x20, rg, 0x00435a40, o);
    C(R, E - 0x20, rg, 0x00668060, u32(s));
    return C(R, E - 0x20, rg, 0x00435a40, o);
  });

  // 005ed300 FOG_OF_WAR_MANAGER (a, msg; ret 8): ebx saved at E-4. With
  // the new-day flag, byte +8, a == 0 and the period word 0: 00435a80,
  // then 00427310 on each non-null element of the list +0xc (count dword
  // +0x14).
  def(0x005ed300, 2, 'u32', (R, s, a, msg) => {
    const m = R.m, E = R.sp;
    saveReg(R, u32(E - 4), 'ebx');
    const f = m.u8(NEW_DAY);
    if (f === 0) return 0;
    if (m.u8(u32(s + 8)) === 0) return 0;                // untested
    if (u32(a) !== 0) return u32(a);
    const w = word(R, E - 0xc, { ebx: u32(s) }, msg, E);
    if (!at0(R, E)) return w;
    saveReg(R, u32(E - 8), 'esi');
    C(R, E - 0xc, { ebx: u32(s) }, 0x00435a80, null);
    let n = m.u32(u32(s + 0x14));
    if ((n | 0) <= 0) return n;
    saveReg(R, u32(E - 0xc), 'edi');
    const l = u32(s + 0xc);
    for (let i = 0; i < (n | 0); i++) {
      const rg = { ebx: u32(s), esi: i, edi: l };
      const e = u32(withRegs(R, rg, () => vat(R, u32(E - 0x14), l, 0x24, i)));
      if (e !== 0) C(R, E - 0x10, rg, 0x00427310, e);
      n = m.u32(u32(s + 0x14));
    }
    return n;
  });

  // 006117c0 INJURY_MANAGER (a, msg; ret 8): edi saved at E-4, esi at E-8.
  // With a == 0 and the period word 0: registry value (key 00d0d309) o,
  // 00611140; when o and its 006e02b0: 0060f590, 0060eba0 (on this).
  def(0x006117c0, 2, 'u32', (R, s, a, msg) => {
    const m = R.m, E = R.sp;
    saveReg(R, u32(E - 4), 'edi');
    if (u32(a) !== 0) return u32(a);
    const w = word(R, E - 0xc, { edi: u32(s) }, msg, E);
    if (!at0(R, E)) return w;
    saveReg(R, u32(E - 8), 'esi');
    const o = u32(C(R, E - 0x10, { edi: u32(s) }, 0x009824d0, null, m.u8(KEY_OBJ)));
    const rg = { esi: o, edi: u32(s) };
    let r = u32(C(R, E - 0xc, rg, 0x00611140, u32(s)));
    if (o === 0) return r;                                // untested
    if ((u32(C(R, E - 0xc, rg, 0x006e02b0, o)) & 0xff) === 0) return 0;   // untested
    C(R, E - 0xc, rg, 0x0060f590, u32(s));
    return u32(C(R, E - 0xc, rg, 0x0060eba0, u32(s)));
  });

  // 00676fe0 SCOUT_MANAGER (a, msg; ret 8): esi saved at E-4. With a == 0
  // and the period word 0: 009824d0 (unused); unless 00435020(date) on
  // 00d54fa4: 00673000, 00676e40 and 0066ec60 (on this with the date), and
  // when the last says so 0066ecd0.
  def(0x00676fe0, 2, 'u32', (R, s, a, msg) => {
    const m = R.m, E = R.sp;
    saveReg(R, u32(E - 4), 'esi');
    if (u32(a) !== 0) return u32(a);
    const w = word(R, E - 0xc, { esi: u32(s) }, msg, E);
    if (!at0(R, E)) return w;
    const rg = { esi: u32(s) };
    C(R, E - 0xc, rg, 0x009824d0, null, m.u8(KEY_OBJ));
    const past = u32(C(R, E - 0xc, rg, 0x00435020, 0x00d54fa4, DATE)) & 0xff;
    if (past !== 0) return past;                          // untested
    C(R, E - 0xc, rg, 0x00673000, u32(s), DATE);
    C(R, E - 0xc, rg, 0x00676e40, u32(s), DATE);
    const y = u32(C(R, E - 0xc, rg, 0x0066ec60, u32(s), DATE));
    if ((y & 0xff) === 0) return y;
    return u32(C(R, E - 8, rg, 0x0066ecd0, u32(s)));
  });

  // 006bf0d0 TRAINING_MANAGER (a, msg; ret 8): edi saved at E-4. With
  // a == 0: the period word, 00435a80 (unused); at 0: 006bec60 and
  // 006becc0 with the game's day-and-year dword (esi saved at E-8).
  def(0x006bf0d0, 2, 'u32', (R, s, a, msg) => {
    const m = R.m, E = R.sp;
    saveReg(R, u32(E - 4), 'edi');
    if (u32(a) !== 0) return u32(a);
    word(R, E - 0xc, { edi: u32(s) }, msg, E);
    const r = u32(C(R, E - 8, { edi: u32(s) }, 0x00435a80, null));
    if (!at0(R, E)) return r;
    saveReg(R, u32(E - 8), 'esi');
    const d = m.u32(DAY);
    const rg = { esi: d, edi: u32(s) };
    C(R, E - 0x10, rg, 0x006bec60, u32(s), d);
    return u32(C(R, E - 0x10, rg, 0x006becc0, u32(s), d));
  });

  // 005d7a60 AWOL_MANAGER (a, msg; ret 8): esi saved at E-4; registry
  // value (key 00d0d309); with it, its 006e02b0, a == 0 and the period
  // word 0: 005d70a0 (this).
  def(0x005d7a60, 2, 'u32', (R, s, a, msg) => {
    const m = R.m, E = R.sp;
    saveReg(R, u32(E - 4), 'esi');
    const rg = { esi: u32(s) };
    const o = u32(C(R, E - 0xc, rg, 0x009824d0, null, m.u8(KEY_OBJ)));
    if (o === 0) return 0;                                // untested
    const on = u32(C(R, E - 8, rg, 0x006e02b0, o)) & 0xff;
    if (on === 0) return lo(o, 0);                       // untested
    if (u32(a) !== 0) return u32(a);
    const w = word(R, E - 0xc, rg, msg, E);
    if (!at0(R, E)) return w;
    return u32(C(R, E - 8, rg, 0x005d70a0, u32(s)));
  });

  // 005ea8d0 FINE_MANAGER (a, msg; ret 8): esi saved at E-4; with a == 0,
  // msg and the period word 0: 005ea500 (this).
  def(0x005ea8d0, 2, 'u32', (R, s, a, msg) => {
    const E = R.sp;
    saveReg(R, u32(E - 4), 'esi');
    if (u32(a) !== 0) return u32(a);
    if (u32(msg) === 0) return 0;                         // untested
    const rg = { esi: u32(s) };
    const w = word(R, E - 0xc, rg, msg, E);
    if (!at0(R, E)) return w;
    return u32(C(R, E - 8, rg, 0x005ea500, u32(s)));
  });

  // 005d3090 AWARD_MANAGER (a, msg; ret 8): esi saved at E-4; with a == 0,
  // the new-day flag and the period word 0: 009824d0 (unused), 005d1870
  // and 005d13a0 (this, the game date).
  def(0x005d3090, 2, 'u32', (R, s, a, msg) => {
    const m = R.m, E = R.sp;
    saveReg(R, u32(E - 4), 'esi');
    if (u32(a) !== 0) return u32(a);
    const f = m.u8(NEW_DAY);
    if (f === 0) return 0;
    const rg = { esi: u32(s) };
    const w = word(R, E - 0xc, rg, msg, E);
    if (!at0(R, E)) return w;
    C(R, E - 0xc, rg, 0x009824d0, null, m.u8(KEY_OBJ));
    C(R, E - 0xc, rg, 0x005d1870, u32(s), DATE);
    return u32(C(R, E - 0xc, rg, 0x005d13a0, u32(s), DATE));
  });

  // 006558e0 PERSON_RECORD_MANAGER (a, msg; ret 8): esi saved at E-4. With
  // a == 0 and msg: the period word; on day 1 at period 0, when the
  // registry value's 006e02b0 is set: 00655710. Then at period 0 when the
  // game date's 00976110 is 1: 006557b0.
  def(0x006558e0, 2, 'u32', (R, s, a, msg) => {
    const m = R.m, E = R.sp;
    saveReg(R, u32(E - 4), 'esi');
    if (u32(a) !== 0) return u32(a);
    if (u32(msg) === 0) return 0;                         // untested
    const rg = { esi: u32(s) };
    let r = u32(C(R, E - 0xc, rg, 0x009741b0, u32(msg), u32(E + 4)));
    if (m.u16(DAY) === 1) {
      if (m.u16(u32(E + 4)) !== 0) return r;
      const o = u32(C(R, E - 0xc, rg, 0x009824d0, null, m.u8(KEY_OBJ)));
      r = u32(C(R, E - 8, rg, 0x006e02b0, o));
      if ((r & 0xff) !== 0) r = u32(C(R, E - 8, rg, 0x00655710, u32(s)));
    }
    if (m.u16(u32(E + 4)) !== 0) return r;
    r = u32(C(R, E - 8, rg, 0x00976110, DATE));
    if ((r & 0xffff) !== 1) return r;
    return u32(C(R, E - 8, rg, 0x006557b0, u32(s)));
  });

  // 00652360 (thiscall on OFFICIAL_MANAGER): when byte +0x30 is set, for
  // each i < the dword +0x18 (signed), the slot the list +0x10 gives (vf8,
  // a pointer to an entry pointer): a non-null entry gets byte +4 = 0
  // (the slot asked for again); then +0x30 = 0. Saves ebx, ebp, edi, esi
  // at E-4 .. E-0x10.
  def(0x00652360, 0, 'u32', (R, s) => {
    const m = R.m, E = R.sp;
    saveReg(R, u32(E - 4), 'ebx');
    const f = m.u8(u32(s + 0x30));
    if (f === 0) return 0;                                // eax: al over the caller's
    saveReg(R, u32(E - 8), 'ebp');
    saveReg(R, u32(E - 0xc), 'edi');
    const n = m.u32(u32(s + 0x18)) | 0;
    let eax = f;
    if (n > 0) {
      saveReg(R, u32(E - 0x10), 'esi');
      const l = u32(s + 0x10);
      for (let i = 0; i < n; i++) {
        const rg = { ebx: u32(s), ebp: u32(n), esi: l, edi: i };
        eax = u32(withRegs(R, rg, () => vat(R, u32(E - 0x18), l, 0x20, i)));
        if (m.u32(eax) !== 0) {
          eax = u32(withRegs(R, rg, () => vat(R, u32(E - 0x18), l, 0x20, i)));
          eax = m.u32(eax);
          m.w8(u32(eax + 4), 0);
        }
      }
    }
    m.w8(u32(s + 0x30), 0);
    return eax;
  });

  // 006529d0 OFFICIAL_MANAGER (a, msg; ret 8): esi saved at E-4. With
  // a == 0 and the period word 0: 009824d0 (unused), 00652360; on day 1
  // also 006525b0 (on this).
  def(0x006529d0, 2, 'u32', (R, s, a, msg) => {
    const m = R.m, E = R.sp;
    saveReg(R, u32(E - 4), 'esi');
    if (u32(a) !== 0) return u32(a);
    const rg = { esi: u32(s) };
    const w = word(R, E - 0xc, rg, msg, E);
    if (!at0(R, E)) return w;
    C(R, E - 0xc, rg, 0x009824d0, null, m.u8(KEY_OBJ));
    let r = u32(C(R, E - 8, rg, 0x00652360, u32(s)));
    if (m.u16(DAY) !== 1) return r;
    return u32(C(R, E - 8, rg, 0x006525b0, u32(s)));
  });

  // 005dfcb0 DISPUTE_MANAGER (a, msg; ret 8): SEH (handler 00a624f8); ebx,
  // edi saved at E-0x4c, E-0x50; this at E-0x44, the registry values of
  // keys 00d0d30e and 00d0d312 at E-0x3c and E-0x40; a local at E-0x38
  // built by 0074b770 and given the vftables 00bede8c / 00bede80, with
  // E-0x18, E-0x14 and byte E-0xe cleared. a != 0 returns (eax: the local);
  // the a == 0 body is not ported.
  def(0x005dfcb0, 2, 'u32', (R, s, a) => {
    const m = R.m, E = R.sp;
    const done = seh(R, E, 0x00a624f8);
    try {
      saveReg(R, u32(E - 0x4c), 'ebx');
      saveReg(R, u32(E - 0x50), 'edi');
      m.w32(u32(E - 0x44), u32(s));
      const rg = { edi: u32(s) };
      const o1 = u32(C(R, E - 0x58, rg, 0x009824d0, null, m.u8(0x00d0d30e)));
      m.w32(u32(E - 0x3c), o1);
      const o2 = u32(C(R, E - 0x5c, rg, 0x009824d0, null, m.u8(0x00d0d312)));
      m.w32(u32(E - 0x40), o2);
      const r = u32(C(R, E - 0x54, rg, 0x0074b770, u32(E - 0x38)));
      m.w32(u32(E - 0x38), 0x00bede8c);
      m.w32(u32(E - 0x34), 0x00bede80);
      m.w32(u32(E - 0x18), 0);
      m.w32(u32(E - 0x14), 0);
      m.w8(u32(E - 0xe), 0);
      m.w32(u32(E - 4), 0);
      if (u32(a) !== 0) return r;
      return body(0x005dfd2b, '005dfcb0: the time-message body');
    } finally {
      done();
    }
  });

  // 00434fe0 (thiscall on a date): the period byte +8 as HHMM ((p-1)/4+6
  // hours, quarter (p-1)%4 as 15 minutes; 0 for period 0)
  def(0x00434fe0, 0, 'u32', (R, d) => {
    const p = (R.m.u8(u32(d + 8)) << 24) >> 24;
    if (p === 0) return 0;
    const q = p - 1;
    return u32((Math.trunc(q / 4) + 6) * 100 + (q % 4) * 15);
  });
  // 00435a60 (thiscall): al = byte +0x119
  def(0x00435a60, 0, 'u8', (R, s) => R.m.u8(u32(s + 0x119)));

  // 006a4c70 SIMULATED_STATS_MANAGER (a, msg; ret 8): esi, edi saved at
  // E-4, E-8; registry value (key 00d0d309, 981500 with 00bfe468 when
  // none); when its 00435a60 and 006e02b0 are set and the game time
  // (00434fe0) is 11:30 (0x46a): 006a4030 (this). Any a.
  def(0x006a4c70, 2, 'u32', (R, s) => {
    const E = R.sp;
    saveReg(R, u32(E - 4), 'esi');
    saveReg(R, u32(E - 8), 'edi');
    const o = regObj(R, E - 0x10, { edi: u32(s) }, 0x00bfe468);
    if (o === 0) return 0;                                // untested
    const rg = { esi: o, edi: u32(s) };
    let r = u32(C(R, E - 0xc, rg, 0x00435a60, o)) & 0xff;
    if (r === 0) return lo(o, 0);                        // untested
    r = u32(C(R, E - 0xc, rg, 0x006e02b0, o)) & 0xff;
    if (r === 0) return lo(o, 0);                        // untested
    r = u32(C(R, E - 0xc, rg, 0x00434fe0, DATE));
    if ((r & 0xffff) !== 0x46a) return r;
    return u32(C(R, E - 0xc, rg, 0x006a4030, u32(s)));
  });

  const api = { PORTS: P, SPEC };
  if (node && module.exports) module.exports = api;
  else root.CMGameDayH1 = api;
})(this);
