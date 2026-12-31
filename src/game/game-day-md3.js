// W2-MD3: the rest of the match-day set-up steps 0061c970 n=67 and n=199 of
// the save-222 day (docs/game-day.md, W2-MD3): what 00609ae0's contract
// dates reach through TEAM_CONTAINER vf8 007a65e0 / 007af180, and what the
// set-up runs after it (the competition filter of 007d6480, the dates of
// 007b8640, CLUB::add_person 00759c00 and the small functions under the
// transfer / training code), ported from cm0304.exe 4.1.5.
//
// Conventions as in game-day-md1.js: a port is fn(R, ecx, ...stack
// arguments); `E` is its entry esp (R.sp when called: the return-address
// slot); callees are entered at the original's esp for the call (`at` /
// `vat` of game-rules-base.js); argument values come from the JS
// parameters (docs/game-heap.md 40) except where the original writes or
// re-reads its own argument slot (noted). Checked step by step against the
// save-222 day (tools/game-oracle/w2s_steps.js; src/test/game-day-md3.test.js).
// Branches the day does not take are ported from the disassembly and marked
// "untested", or throw Unported with the address ("not ported", so the step
// runner reports a stop). Registered through game-load.js's PORTS.
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const B = node ? require('./game-rules-base.js') : root.CMGameRulesBase;
  const Rt = node ? require('./game-rt.js') : root.CMGameRt;
  const { at, vat } = B;

  const u32 = v => v >>> 0;
  const i8 = v => (v << 24) >> 24;
  const i16 = v => (v << 16) >> 16;

  const P = {};
  const SPEC = {};
  function def(addr, args, ret, fn, extra) {
    P[addr] = fn;
    SPEC[addr] = Object.assign({ args, ret }, extra || {});
  }
  const stop = (a, what) => new Rt.Unported('0x' + a.toString(16).padStart(8, '0') + ' not ported (' + what + ')');
  const save = (R, E, ...regs) => regs.forEach((r, i) => B.saveReg(R, u32(E - 4 * (i + 1)), r));

  const TEB = 0x0efe0000;
  // an SEH record at E-0xc .. E-4 (state -1), linked into fs:[0] when the
  // thread block is mapped; the returned function unlinks it
  function seh(R, E, handler) {
    const m = R.m;
    m.w32(u32(E - 4), 0xffffffff);
    m.w32(u32(E - 8), handler);
    if (!m.segments.some(g => g.base === TEB)) return () => {};
    m.w32(u32(E - 0xc), m.u32(TEB));
    m.w32(TEB, u32(E - 0xc));
    return () => m.w32(TEB, m.u32(u32(E - 0xc)));
  }
  // the secondary base of an object with a virtual base: p + 4 plus the
  // offset at [[p + 4] + 4]
  const vbase = (m, p) => u32(p + 4 + (m.u32(u32(m.u32(u32(p + 4)) + 4)) | 0));
  const REGISTRY = 0x009824d0;
  const D74 = 0x0074d2f0;            // the team's club (W1)

  // ---------------------------------------------------------------------
  // 00609ae0's contract dates: 007a7360 / 007a73c0 -> TEAM_CONTAINER vf8
  // ---------------------------------------------------------------------

  // 007a65e0 (TEAM_CONTAINER vf8; a): the rule-group registry entry of
  // [00d0d30c]; when vf +0x18 is set 007af180(this, a) on it, else vf
  // +0x20(1)
  def(0x007a65e0, 1, 'u32', (R, t, a) => {
    const E = R.sp;
    save(R, E, 'esi', 'edi');
    const reg = u32(at(R, u32(E - 0x10), REGISTRY, null, R.m.u8(0x00d0d30c)));
    return B.withRegs(R, { esi: u32(t), edi: reg }, () => {
      if ((vat(R, u32(E - 0xc), t, 0x18) & 0xff) !== 0) return u32(at(R, u32(E - 0x14), 0x007af180, reg, t, a));
      return u32(vat(R, u32(E - 0x10), t, 0x20, 1));                                         // untested
    });
  });
  // 007af180 (registry entry; p, flag): with p's vf +0x18 set, the object
  // vf +0x20(1) of p+0x9c when it answers (flag bit 0 or its byte +0x14),
  // else [[p+0x9c]+0x88]+0x70 when set (flag bit 0 or its byte +0x14);
  // otherwise the first element (vf +0x24 of the list this+0xc, count byte
  // this+0x14) whose byte +0x2d is 2 (1 when vf +0x18 is clear). The loop
  // index is the low byte of the flag's argument slot, and the whole dword
  // goes to vf +0x24 (as the original).
  def(0x007af180, 2, 'u32', B.keepRegs((R, t, p, flag) => {
    const m = R.m;
    const E = R.sp;
    save(R, E, 'ebx', 'ebp', 'esi', 'edi');
    const C = u32(E - 0x14), C1 = u32(E - 0x18);
    const rg = R.regs = Object.assign({}, R.regs, { ebp: u32(t), esi: u32(p) });
    const list = u32(t + 0xc);
    const scan = kind => {
      m.w8(u32(E + 8), 0);
      if (i8(m.u8(u32(t + 0x14))) <= 0) return 0;                                             // untested
      for (;;) {
        const k = m.u32(u32(E + 8));
        const e = u32(vat(R, C1, list, 0x24, k));
        if (m.u8(u32(e + 0x2d)) === kind) return u32(vat(R, C1, list, 0x24, k));              // untested
        const b = (m.u8(u32(E + 8)) + 1) & 0xff;
        m.w8(u32(E + 8), b);
        if (!(i8(b) < i8(m.u8(u32(t + 0x14))))) return 0;
      }
    };
    if ((vat(R, C, p, 0x18) & 0xff) === 0) return scan(1);                                     // untested
    if (m.u32(u32(p + 0x9c)) === 0) return 0;                                                  // untested
    const bl = flag & 0xff;
    const c = () => m.u32(u32(p + 0x9c));
    const first = u32(vat(R, C1, c(), 0x20, 1));
    if (rg.ebx !== undefined && rg.ebx !== null) rg.ebx = u32((rg.ebx & 0xffffff00) | bl);
    if (first !== 0) {
      // the data always has bit 0 of the flag set (0x007af1bb untested)
      if ((bl & 1) !== 0 || m.u8(u32(u32(vat(R, C1, c(), 0x20, 1)) + 0x14)) !== 0) {
        m.w32(C1, 0x007af1dc);                                              // the return address: a round's entry has the bytes later
        return u32(vat(R, C1, c(), 0x20, 1));
      }
    }
    const a = m.u32(u32(m.u32(u32(c() + 0x88)) + 0x70));                                       // untested from here
    if (a !== 0 && ((bl & 1) !== 0 || m.u8(u32(a + 0x14)) !== 0)) return a;
    return scan(2);
  }));

  // ---------------------------------------------------------------------
  // 007d6480 with its filters (game-load.js ports only the unfiltered call)
  // ---------------------------------------------------------------------

  // 007a6120 (an entry): its byte +0x2d is neither 0, 1 nor 9 (al only)
  def(0x007a6120, 0, 'u32', (R, t) => {
    const b = R.m.u8(u32(t + 0x2d));
    return b === 0 || b === 1 ? 0 : (b !== 9 ? 1 : 0);
  });
  // 007d58f0 (stdcall; a, b): a is b, or their kinds (vf 8) are 6 and 4 in
  // either order (al only)
  def(0x007d58f0, 2, 'u32', (R, _, a, b) => {
    const E = R.sp;
    save(R, E, 'esi', 'edi');
    const S = u32(E - 0xc);
    if (u32(a) === u32(b)) return 1;
    if (a === 0 || b === 0) return 0;                                                          // untested
    if (u32(vat(R, S, a, 8)) === 6 && u32(vat(R, S, b, 8)) === 4) return 1;                   // untested
    if (u32(vat(R, S, a, 8)) !== 4) return 0;                                                  // untested
    return u32(vat(R, S, b, 8)) === 6 ? 1 : 0;                                                 // untested
  });
  // 007d5950 (stdcall; a, b): a is b, or their kinds (vf 8) are one of the
  // pairs 0x2fd/0x321, 0x6e/0x6f, 0x30a/0x31e in either order, or they
  // share a +0x88 whose kind is 1 (al only)
  def(0x007d5950, 2, 'u32', (R, _, a, b) => {
    const m = R.m;
    const E = R.sp;
    save(R, E, 'esi', 'edi');
    const S = u32(E - 0xc);
    if (u32(a) === u32(b)) return 1;
    if (a === 0 || b === 0) return 0;                                                          // untested
    for (const [x, y] of [[0x2fd, 0x321], [0x321, 0x2fd], [0x6e, 0x6f], [0x6f, 0x6e], [0x30a, 0x31e], [0x31e, 0x30a]]) {
      if (u32(vat(R, S, a, 8)) === x && u32(vat(R, S, b, 8)) === y) return 1;
    }
    const c = m.u32(u32(a + 0x88));
    if (c !== m.u32(u32(b + 0x88)) || c === 0) return 0;
    return u32(vat(R, S, c, 8)) === 1 ? 1 : 0;
  });
  // 007d6480 (this kept; buf, club, match, comp; ret 0x10): the ids (+0x2c,
  // -1 none) of the competitions of the registry entry [00d0d30c] that
  // pass the filters, each once, into buf; al = their count. Locals: the
  // count byte E-0x15, the match's two clubs (0074d2f0 of +0x10 / +0x18) at
  // E-0x10 / E-0x14, its competition's +0x20 +0x20 at E-0xc, the loop index
  // byte E-8 (its upper bytes are the stack's: the whole dword goes to vf
  // +0x24). This replaces compIds of game-load.js (see the hand-back).
  def(0x007d6480, 4, 'u32', (R, t, buf, club, match, comp) => {
    const m = R.m;
    const E = R.sp;
    save(R, u32(E - 0x18), 'ebx', 'ebp', 'esi', 'edi');
    const T1 = u32(E - 0x10), T2 = u32(E - 0x14), CC = u32(E - 0xc), K = u32(E - 8), N = u32(E - 0x15);
    m.w8(N, 0); m.w32(T1, 0); m.w32(T2, 0); m.w32(CC, 0);
    const id = m.u8(0x00d0d30c);
    m.w32(u32(E - 0x30), 0x007d64aa);          // later frames copy it
    const reg = u32(at(R, u32(E - 0x30), REGISTRY, null, id));
    m.w32(u32(E - 4), reg);
    const S = u32(E - 0x2c);
    let edi = 0;
    if (match !== 0) {
      const h = m.u32(u32(match + 0x10));
      m.w32(T1, h !== 0 ? u32(at(R, S, D74, h)) : 0);
      const g = m.u32(u32(match + 0x18));
      m.w32(T2, g !== 0 ? u32(at(R, S, D74, g)) : 0);
      const c8 = m.u32(u32(match + 8));
      if (c8 !== 0 && m.u32(u32(c8 + 0x20)) !== 0) m.w32(CC, m.u32(u32(m.u32(u32(c8 + 0x20)) + 0x20)));
      edi = m.u32(T2);
    }
    m.w8(K, 0);
    if (i8(m.u8(u32(reg + 0x14))) <= 0) return 0;                                              // untested
    const pair = (a, b) => (at(R, u32(E - 0x34), 0x007d58f0, t, a, b) & 0xff) !== 0;
    const same = (a, b) => (at(R, u32(E - 0x34), 0x007d5950, t, a, b) & 0xff) !== 0;
    const top1 = x => x !== 0 && m.u8(u32(m.u32(u32(x + 0x1c)) + 0x10)) === 1;
    // whether entry e passes (true: add its id)
    const passes = e => {
      if (club === 0 && match === 0 && comp === 0) return true;
      if (comp !== 0 && u32(vat(R, S, comp, 0x100)) === e) return true;
      const k2d = m.u8(u32(e + 0x2d));
      if (k2d === 1 || k2d === 0) {
        if (match !== 0) return true;                                                          // untested
        return club !== 0 && top1(club);
      }
      const e10 = () => m.u32(u32(e + 0x10));
      if ((at(R, S, 0x007a6120, e) & 0xff) !== 0) {
        if (e10() === 0) return true;                                                          // untested
        if (match !== 0) {                                                                     // untested (match filter)
          const c = m.u32(CC);
          if (c !== 0 && pair(m.u32(u32(c + 0x88)), e10())) return true;
          if (top1(m.u32(u32(match + 0x10)))) return true;
          const a = m.u32(T1);
          if (a !== 0 && pair(m.u32(u32(a + 0x88)), e10())) return true;
          if (top1(m.u32(u32(match + 0x18)))) return true;
          if (edi !== 0 && pair(m.u32(u32(edi + 0x88)), e10())) return true;
        }
        if (club === 0) return false;                                                          // untested
        if (u32(at(R, S, D74, club)) === 0) return false;                                      // untested
        const x = e10();
        return pair(m.u32(u32(u32(at(R, S, D74, club)) + 0x88)), x);
      }
      const ec = () => m.u32(u32(e + 0xc));
      if (match !== 0) {                                                                       // untested (match filter)
        const v = ec();
        if (m.u32(CC) === v || m.u32(T1) === v || edi === v) return true;
      }
      if (club !== 0) {
        const v = ec();
        return same(u32(at(R, u32(E - 0x30), D74, club)), v);
      }
      const a = m.u32(T1);                                                                     // untested from here
      if (a !== 0 && same(a, ec())) return true;
      if (edi === 0 || edi === a) return false;
      return same(edi, ec());
    };
    do {
      const e = u32(vat(R, u32(E - 0x30), u32(reg + 0xc), 0x24, m.u32(K)));
      if (m.u8(u32(e + 0x2c)) !== 0xff && passes(e)) {
        const n = m.u8(N), c = m.u8(u32(e + 0x2c));
        let seen = false;
        for (let i = 0; i8(i) < i8(n); i = (i + 1) & 0xff) if (m.u8(u32(buf + i8(i))) === c) { seen = true; break; }
        if (!seen) { m.w8(u32(buf + i8(n)), c); m.w8(N, n + 1); }
      }
      m.w8(K, m.u8(K) + 1);
    } while (i8(m.u8(K)) < i8(m.u8(u32(reg + 0x14))));
    return m.u8(N);
  });

  // ---------------------------------------------------------------------
  // 007b8640 (ACTUAL_COMP vf +0xe8) and the stage date under it
  // ---------------------------------------------------------------------

  const NULL_DATE = 0x00ab53bc;      // SI_SHORT_DATE vftable
  // 007b8640 (ACTUAL_COMP; out, k; ret 8): the date of stage k (-1: the
  // competition's own, cached at +0x100..+0x10a for the game date when k is
  // 0) into out+4 / out+6; eax 0 when it is the null date (1900, day 0),
  // else 1. The argument slot k is rewritten to 0 for -1 (as the original).
  def(0x007b8640, 2, 'u32', (R, t, out, k) => {
    const m = R.m;
    const E = R.sp;
    const isNull = (y, d) => (y === 0x76c && d === 0 ? 0 : 1);
    save(R, u32(E - 0xc), 'ebx');
    let al = k & 0xff;
    if (al === 0xff) { m.w8(u32(E + 8), 0); al = 0; }
    if (al === 0 && m.u16(u32(t + 0x102)) === m.u16(0x00d54f9e) && m.u16(u32(t + 0x100)) === m.u16(0x00d54f9c)) {
      const y = m.u16(u32(t + 0x10a)), d = m.u16(u32(t + 0x108));
      m.w16(u32(out + 6), y);
      m.w16(u32(out + 4), d);
      return isNull(y, d);
    }
    // ebx is the competition from here on (the callees save it: a later
    // message copies the slot), and the calls leave their return addresses
    const at_ = (o, ra, ...x) => { m.w32(u32(E - o), ra); return u32(B.withRegs(R, { ebx: u32(t) }, () => vat(R, u32(E - o), ...x))); };
    let st = 0;
    if (i8(al) >= 0 && i8(al) < i8(m.u8(u32(t + 0x78)))) st = at_(0x18, 0x007b86d7, u32(t + 0x70), 0x24, m.u32(u32(E + 8)));
    save(R, u32(E - 0x10), 'ebp', 'esi', 'edi');
    m.w32(u32(E - 0xc), 0xffffffff);
    if (st !== 0) {
      const r = at_(0x24, 0x007b86f6, st, 0x2c, u32(E - 8));
      m.w16(u32(out + 6), m.u16(u32(r + 6)));
      m.w16(u32(out + 4), m.u16(u32(r + 4)));
    } else {                                                                                   // untested
      const s = u32(vat(R, u32(E - 0x28), t, 0x80, m.u32(u32(E + 8)), u32(E - 0xc)));
      if (s === 0) return 0;
      const r = u32(vat(R, u32(E - 0x24), s, 0x10, u32(E - 8)));
      m.w16(u32(out + 6), m.u16(u32(r + 6)));
      m.w16(u32(out + 4), m.u16(u32(r + 4)));
      vat(R, u32(E - 0x24), s, 0, 1);
    }
    if (m.u8(u32(E + 8)) === 0) {
      m.w16(u32(t + 0x102), m.u16(0x00d54f9e));
      m.w16(u32(t + 0x100), m.u16(0x00d54f9c));
      m.w16(u32(t + 0x10a), m.u16(u32(out + 6)));
      m.w16(u32(t + 0x108), m.u16(u32(out + 4)));
    }
    return isNull(m.u16(u32(out + 6)), m.u16(u32(out + 4)));
  });
  // 004685c0 (STAGE vf11; out; ret 4): out = a date (vftable 00ab53bc)
  // copied from vf +0x10 of the object vf +0x24 gives, or the null date;
  // eax = out
  def(0x004685c0, 1, 'u32', (R, t, out) => {
    const m = R.m;
    const E = R.sp;
    save(R, u32(E - 0x10), 'esi');
    m.w32(u32(E - 0x10), 0);
    let src;
    if (u32(vat(R, u32(E - 0x18), t, 0x24)) !== 0) {
      const o = u32(vat(R, u32(E - 0x18), t, 0x24));
      src = u32(B.withRegs(R, { esi: u32(t) }, () => vat(R, u32(E - 0x1c), o, 0x10, u32(E - 8))));
    } else {                                                                                   // untested
      m.w32(u32(E - 0x10), NULL_DATE);
      m.w16(u32(E - 0xc), 0);
      m.w16(u32(E - 0xa), 0x76c);
      src = u32(E - 0x10);
    }
    m.w32(out, NULL_DATE);
    m.w16(u32(out + 4), m.u16(u32(src + 4)));
    m.w16(u32(out + 6), m.u16(u32(src + 6)));
    return u32(out);
  });
  // 008107e0 (CUP_SETTINGS vf4; out; ret 4): out = the date at +0x10 of the
  // first element of the list +0xc, or the null date when byte +0x14 is 0;
  // eax = out
  def(0x008107e0, 1, 'u32', (R, t, out) => {
    const m = R.m;
    const E = R.sp;
    m.w32(u32(E - 4), 0);
    if (m.u8(u32(t + 0x14)) === 0) {                                                           // untested
      m.w32(out, NULL_DATE);
      m.w16(u32(out + 6), 0x76c);
      m.w16(u32(out + 4), 0);
      return u32(out);
    }
    const r = u32(u32(vat(R, u32(E - 0xc), u32(t + 0xc), 0x24, 0)) + 0x10);
    m.w32(out, NULL_DATE);
    m.w16(u32(out + 4), m.u16(u32(r + 4)));
    m.w16(u32(out + 6), m.u16(u32(r + 6)));
    return u32(out);
  });
  // 007b8ca0 (CUP_STAGE vf33; i): the 8-byte entry i of +0x20 when 0 <= i <
  // the word +0x24, else 0
  def(0x007b8ca0, 1, 'u32', (R, t, i) => {                                                    // untested (not reached)
    const m = R.m;
    const ax = i16(i);
    if (ax <= -1 || ax >= i16(m.u16(u32(t + 0x24)))) return 0;                                 // untested
    return u32(m.u32(u32(t + 0x20)) + 8 * ax);
  });

  // 007b8ce0 (CUP_STAGE): +0x1c
  def(0x007b8ce0, 0, 'u32', (R, t) => R.m.u32(u32(t + 0x1c)));

  // ---------------------------------------------------------------------
  // person kinds (cdecl; the kind byte): al only
  // ---------------------------------------------------------------------

  const kindIs = (...ks) => (R, _, a) => (ks.includes(a & 0xfe) ? 1 : 0);
  def(0x00722520, 1, 'u32', (R, _, a) => a & 1);                                // a player
  def(0x00722530, 1, 'u32', (R, _, a) => (((a & 1) !== 0 ? (a ^ 1) : a) & 0xff) !== 0 ? 1 : 0);
  def(0x00722550, 1, 'u32', kindIs(4));                                         // chairman (sbb: eax 0/1)
  def(0x00722560, 2, 'u32', (R, _, a, b) => {
    const k = a & 0xfe;
    if (k === 6) return 1;
    if ((b & 0xff) === 0) return 0;
    return k === 0xa || k === 8 || k === 0x18 ? 1 : 0;
  });
  def(0x007225c0, 1, 'u32', kindIs(0x10, 0x12));                                // manager (eax 0/1)
  def(0x007225e0, 1, 'u32', kindIs(0x1a, 0x1c));
  def(0x00722600, 1, 'u32', kindIs(0x14, 0x1a));
  def(0x00722620, 1, 'u32', kindIs(2, 0x1c));
  def(0x00722640, 1, 'u32', kindIs(0xe));
  def(0x00722650, 1, 'u32', kindIs(0xc));

  // ---------------------------------------------------------------------
  // CLUB::add_person and its small callees
  // ---------------------------------------------------------------------

  // 004024c0 (VIRTUAL_PLAYER vf36 thunk at +0x28): ecx -= [ecx-4], then
  // 0072a520: 006de350 on ecx-0x1c and a tail jump to vf +0x90 of the
  // result's secondary base
  def(0x004024c0, 0, 'u32', (R, t) => {
    const m = R.m;
    const E = R.sp;
    const c = u32(t - m.u32(u32(t - 4)) - 0x1c);
    const r = u32(at(R, u32(E - 4), 0x006de350, c));
    return u32(vat(R, E, vbase(m, r), 0x90));
  });
  // 0072e9c0 (a; ret 4): [esi+8] = vf +4 of [[this+0x34]] on a's secondary
  // base esi; al = 1
  def(0x0072e9c0, 1, 'u32', (R, t, a) => {
    const m = R.m;
    const E = R.sp;
    if (a === 0) throw stop(0x0072e9c9, 'the null person: the original writes [8]');           // untested
    save(R, E, 'esi');
    const s = vbase(m, a);
    const r = u32(vat(R, u32(E - 0xc), m.u32(m.u32(u32(t + 0x34))), 4, s));
    m.w32(u32(s + 8), r);
    return u32((r & 0xffffff00) | 1);
  });
  const ERR = 'an error report (0097cd70)';
  // 00759c00 CLUB::add_person (club; person, kind, team, staff, how, quiet;
  // ret 0x18). SEH frame E-0xc (handler 00a76468); the team argument slot
  // E+0xc is rewritten when the team is not the club's (as the original),
  // the staff slot E+0x10 takes 007220b0 for staff kinds. The error reports
  // (non-player without a record, second chairman / manager, a player
  // already in the squad, not a player) throw Unported.
  def(0x00759c00, 6, 'u32', (R, t, p, kind, team, staff, how, quiet) => {
    const m = R.m;
    const E = R.sp;
    const done = seh(R, E, 0x00a76468);
    save(R, u32(E - 0x28), 'ebx', 'ebp', 'esi', 'edi');
    const S = u32(E - 0x3c), S2 = u32(E - 0x40);
    try {
      let edi = u32(team);
      if (edi === 0 || m.u32(u32(edi + 0x1c)) !== u32(t)) {
        edi = i8(m.u8(u32(t + 0x60))) <= 0 ? 0 : u32(vat(R, S2, u32(t + 0x58), 0x24, 0));     // untested (0)
        m.w32(u32(E + 0xc), edi);
      }
      if ((how & 0xff) === 0xff) {
        let esi = 0;
        if (u32(vat(R, S, p, 0x90)) !== 0) esi = u32(at(R, S, D74, u32(vat(R, S, p, 0x90))));
        vat(R, S2, p, 0x1e4, edi);
        if (m.u8(0x00d54fb0) !== 0 && edi !== 0 && u32(at(R, S, D74, edi)) !== esi) vat(R, S, p, 0x18); // untested (the call)
        if (staff !== 0 && u32(at(R, S, 0x00722030, p)) !== 0) {                               // untested
          const x = u32(at(R, S, 0x00722030, p));
          m.w16(u32(x + 0x46), m.u16(u32(staff + 6)));
          m.w16(u32(x + 0x44), m.u16(u32(staff + 4)));
        }
      }
      const k = u32(kind);
      let st = u32(staff);
      if ((at(R, S2, 0x00722530, null, k) & 0xff) !== 0) {                                    // untested (staff)
        const r = u32(at(R, S, 0x007220b0, p));
        m.w32(u32(E + 0x10), r);
        st = r;
        if (r === 0) throw stop(0x00759cf8, ERR);
        if ((vat(R, S, p, 0x138) & 0xff) !== 0) {
          const x = u32(at(R, S, 0x00722070, p));
          if (x !== 0) vat(R, S2, u32(x + 0xa0), 0xc8, k);
        }
      }
      if ((at(R, S2, 0x00722550, null, k) & 0xff) !== 0) {                                    // untested (chairman)
        if (m.u32(u32(t + 0xb4)) !== 0) throw stop(0x00759d8f, ERR);
        m.w32(u32(t + 0xb4), st);
      }
      if ((at(R, u32(E - 0x44), 0x00722560, null, k, 1) & 0xff) !== 0) {
        vat(R, S2, u32(t + 0xb8), 4, st);                                                      // untested
      }
      if ((at(R, S2, 0x007225c0, null, k) & 0xff) !== 0) {
        if (m.u32(u32(edi + 0x4c)) !== 0) throw stop(0x00759e5c, ERR);                         // untested
        if ((at(R, S2, 0x007225c0, null, k) & 0xff) !== 0) {
          // who stood in for a manager goes back to his own work
          const x = u32(at(R, S, 0x00753030, t)), slot = u32(edi + 0x4c), him = () => vbase(m, m.u32(slot));
          m.w32(slot, x);
          if (x !== 0 && (at(R, S2, 0x007225e0, null, u32(vat(R, S, him(), 0x9c))) & 0xff) !== 0) {
            if ((vat(R, S, him(), 0x9c) & 0xff) === 0x1a) vat(R, S2, him(), 0x1e8, 0x14);
            if ((vat(R, S, him(), 0x9c) & 0xff) === 0x1c) vat(R, S2, him(), 0x1e8, 2);
          }
          m.w32(slot, st);
        }
        if ((vat(R, S, p, 0x140) & 0xff) !== 0) throw stop(0x00759fcf, 'a human manager');     // untested
      }
      const esi = st;
      if ((at(R, S2, 0x00722620, null, k) & 0xff) !== 0 || (at(R, S2, 0x00722600, null, k) & 0xff) !== 0) {
        vat(R, S2, u32(edi + 0x6c), 4, esi);                                                   // untested
      }
      if ((at(R, S2, 0x00722640, null, k) & 0xff) !== 0) vat(R, S2, u32(t + 0xc4), 4, esi);   // untested
      if ((at(R, S2, 0x00722650, null, k) & 0xff) !== 0) vat(R, S2, u32(edi + 0x50), 4, esi);  // untested
      if ((at(R, S2, 0x00722520, null, k) & 0xff) !== 0) {
        // 0075a049: a player
        const pl = u32(at(R, S, 0x007220f0, p));
        m.w32(u32(E - 0x28), pl);
        if (pl === 0) throw stop(0x0075a05c, ERR);                                             // untested
        const tm = edi;
        const list = u32(tm + 0x5c);
        // a T_EQUALITY_FINDER on the stack: vftable at E-0x24, the
        // player's address at E-0x20
        m.w32(u32(E - 0x24), 0x00afc6a4);
        m.w32(u32(E - 0x20), u32(E - 0x28));
        if (m.u32(u32(tm + 0x60)) !== 0) {
          const last = i16(m.u16(u32(list + 8))) - 1;
          for (let i = 0; i <= last; i++) {
            const a = u32(m.u32(u32(list + 4)) + 4 * i);
            if ((vat(R, S2, u32(E - 0x24), 0, a) & 0xff) !== 0) throw stop(0x0075a18b, ERR);  // untested
          }
        }
        vat(R, S2, list, 4, m.u32(u32(E - 0x28)));
        let q;
        if (m.u8(0x00d54fb0) === 0 || (how & 0xff) !== 0xff) q = u32(quiet);                    // untested
        else {
          q = u32(at(R, S, 0x00722050, vbase(m, m.u32(u32(E - 0x28)))));
          if (q !== 0 && (quiet & 0xff) === 0) {
            // his value to the club, then his worth to it (00685e10, 0067e930)
            B.withRegs(R, Object.assign({}, R.regs, { ebx: u32(t), esi: q, edi: list }), () => {
              at(R, S2, 0x007852e0, q, u32(at(R, u32(E - 0x44), 0x00685e10, t, q, t)));
              const rep = u32(vat(R, S2, q, 8));
              at(R, S2, 0x00769f00, q, u32(at(R, u32(E - 0x4c), 0x0067e930, q, t, 1, rep, 0)));
            });
          }
        }
        if (u32(at(R, S, 0x00753030, t)) !== 0) {
          const y = u32(at(R, S, 0x00753030, t));
          if ((vat(R, S, vbase(m, y), 0x140) & 0xff) !== 0 && q !== 0) at(R, S, 0x0076e430, q); // untested
        }
      }
      if ((how & 0xff) === 0xff) {
        vat(R, S2, p, 0x1e8, k);
        return 1;
      }
      // untested: 00722030's record and 00761e50
      if (u32(at(R, S, 0x00722030, p)) === 0) return 0;
      at(R, u32(E - 0x48), 0x00761e50, u32(at(R, S, 0x00722030, p)), edi, u32(how), k);
      return 1;
    } finally { done(); }
  });

  // ---------------------------------------------------------------------
  // small functions under the transfer / training code of the set-up
  // ---------------------------------------------------------------------

  // 00411ed0: vf +0xac >= 15 (signed byte); the upper bytes of eax are
  // vf +0xac's
  def(0x00411ed0, 0, 'u32', (R, t) => {
    const r = u32(vat(R, u32(R.sp - 4), t, 0xac));
    return u32((r & 0xffffff00) | (i8(r) >= 0xf ? 1 : 0));
  });
  // 0076d3f0 / 0076d410 (ACTUAL_PLAYER vf41 / vf43): vf +0x18(9 / 0xb)
  def(0x0076d3f0, 0, 'u32', (R, t) => u32(vat(R, u32(R.sp - 8), t, 0x18, 9)));
  def(0x0076d410, 0, 'u32', (R, t) => u32(vat(R, u32(R.sp - 8), t, 0x18, 0xb)));
  // 006c20e0 (a, b; ret 8): 00807590(a) on 006c02f0(b) when a is a player
  // (007220f0) and 006c02f0 gives one; else 0
  // b: 007ce750 (game-matchday-b4b.js) pushes only a; b is the value it left
  // pushed for 007ce5c0, so it is read from the slot when not passed.
  def(0x006c20e0, 2, 'u32', (R, t, a, b) => {
    const E = R.sp;
    if (b === undefined) b = R.m.u32(u32(E + 8));
    save(R, E, 'esi', 'edi');
    if (u32(at(R, u32(E - 0xc), 0x007220f0, a)) === 0) return 0;                               // untested
    const r = u32(at(R, u32(E - 0x10), 0x006c02f0, t, b));
    if (r === 0) return 0;                                                                     // untested
    return u32(at(R, u32(E - 0x10), 0x00807590, r, a));
  });
  // 006c02f0 (p; ret 4): [[vf +0x20(1) of 0074d2f0(p)]+0x28]+0x4c when the
  // chain is set, else this+0x450
  def(0x006c02f0, 1, 'u32', (R, t, p) => {
    const m = R.m;
    const E = R.sp;
    save(R, E, 'esi', 'edi');
    const S = u32(E - 0xc), S2 = u32(E - 0x10);
    const o = () => u32(vat(R, S2, u32(at(R, S, D74, p)), 0x20, 1));
    if (p !== 0 && u32(at(R, S, D74, p)) !== 0 && o() !== 0 && m.u32(u32(o() + 0x28)) !== 0 &&
      m.u32(u32(m.u32(u32(o() + 0x28)) + 0x4c)) !== 0) return m.u32(u32(m.u32(u32(o() + 0x28)) + 0x4c));
    return m.u32(u32(t + 0x450));                                                              // untested
  });
  // 00807590 (p; ret 4): with [[this+0x34]+0xc] set and byte +0x44 set:
  // 00722860 / 00723440 on p (by the kind 3 of its +0x88); else al 0
  def(0x00807590, 1, 'u32', (R, t, p) => {
    const m = R.m;
    const E = R.sp;
    save(R, E, 'esi');
    const a = m.u32(u32(t + 0x34));
    const s = a !== 0 ? m.u32(u32(a + 0xc)) : 0;
    if (s === 0 || m.u8(u32(t + 0x44)) === 0) return 0;
    if (u32(vat(R, u32(E - 8), m.u32(u32(s + 0x88)), 8)) === 3) {                              // untested from here
      return (at(R, u32(E - 0xc), 0x00722860, p, s) & 0xff) === 0 ? 1 : 0;
    }
    return (at(R, u32(E - 0x14), 0x00723440, p, s, 1, 1) & 0xff) === 0 ? 0 : 1;
  });
  // 0076b5e0 (ACTUAL_PLAYER vf19; a; ret 4): an element (vf +0x24 of the
  // list at base+0x4c, count byte base+0x54, base = this + [[this+4]+8])
  // with +8 == a and vf +0x58 set. The loop index is the low byte of the
  // dword pushed from ecx at E-4 (the whole dword goes to vf +0x24).
  def(0x0076b5e0, 1, 'u32', (R, t, a) => {
    const m = R.m;
    const E = R.sp;
    m.w32(u32(E - 4), t);
    save(R, u32(E - 4), 'ebx', 'esi', 'edi');
    const base = () => u32(t + m.u32(u32(m.u32(u32(t + 4)) + 8)));
    m.w8(u32(E - 4), 0);
    if (i8(m.u8(u32(base() + 0x54))) <= 0) return 0;                                           // untested
    for (;;) {
      const e = u32(vat(R, u32(E - 0x18), u32(base() + 0x4c), 0x24, m.u32(u32(E - 4))));
      if (m.u32(u32(e + 8)) === u32(a) && (vat(R, u32(E - 0x14), e, 0x58) & 0xff) !== 0) return 1;
      const b = (m.u8(u32(E - 4)) + 1) & 0xff;
      m.w8(u32(E - 4), b);
      if (!(i8(b) < i8(m.u8(u32(base() + 0x54))))) return 0;
    }
  });
  // 00722d30: [r+0x38] of r = vf +0xd8 when 00781d60(r) is set, else 0
  def(0x00722d30, 0, 'u32', (R, t) => {
    const E = R.sp;
    save(R, E, 'esi');
    const r = u32(vat(R, u32(E - 8), t, 0xd8));
    if (r === 0) return 0;
    if (u32(at(R, u32(E - 8), 0x00781d60, r)) === 0) return 0;                                 // untested
    return R.m.u32(u32(r + 0x38));                                                             // untested
  });
  // 00781d60: 0074d2e0 on +0x38 (tail jump) when set, else 0
  def(0x00781d60, 0, 'u32', (R, t) => {                                                       // untested
    const c = R.m.u32(u32(t + 0x38));
    return c !== 0 ? u32(at(R, R.sp, 0x0074d2e0, c)) : 0;
  });
  // 0075f880 (secondary base; this-0x6c is a list, count byte this-0x64):
  // the first element whose vf +0x1c byte is 5, else 0. Loop index as
  // 0076b5e0 (the dword pushed from ecx at E-4).
  def(0x0075f880, 0, 'u32', (R, t) => {
    const m = R.m;
    const E = R.sp;
    m.w32(u32(E - 4), t);
    save(R, u32(E - 4), 'ebx', 'ebp', 'esi', 'edi');
    m.w8(u32(E - 4), 0);
    if (i8(m.u8(u32(t - 0x64))) <= 0) return 0;                                                // untested
    for (;;) {
      const e = u32(vat(R, u32(E - 0x1c), u32(t - 0x6c), 0x24, m.u32(u32(E - 4))));
      if ((vat(R, u32(E - 0x18), e, 0x1c) & 0xff) === 5) return e;                             // untested
      const b = (m.u8(u32(E - 4)) + 1) & 0xff;
      m.w8(u32(E - 4), b);
      if (!(i8(b) < i8(m.u8(u32(t - 0x64))))) return 0;
    }
  });
  // 0075f3d0 (secondary base): the signed byte +0x10 of [this-0x38], or 0
  def(0x0075f3d0, 0, 'u32', (R, t) => {
    const a = R.m.u32(u32(t - 0x38));
    return a !== 0 ? u32(i8(R.m.u8(u32(a + 0x10)))) : 0;                                       // untested (0)
  });
  // 0076dcc0 (ACTUAL_PLAYER thunk at +0x164): ecx - [ecx-4] + 0xcc, then a
  // tail jump to 0075f3d0
  def(0x0076dcc0, 0, 'u32', (R, t) => u32(at(R, R.sp, 0x0075f3d0, u32(t - R.m.u32(u32(t - 4)) + 0xcc))));
  // 0076daf0 (ACTUAL_PLAYER thunk at +0x164): ecx - [ecx-4] + 0xcc, then a
  // tail jump to 0075f880
  def(0x0076daf0, 0, 'u32', (R, t) => u32(at(R, R.sp, 0x0075f880, u32(t - R.m.u32(u32(t - 4)) + 0xcc))));
  // 0079abe0 (k; ret 4): an element (vf +0x1c, count byte +8) whose +4 has
  // kind (vf 8) k and that 00787aa0 accepts; al 1 / 0. Loop index as
  // 0076b5e0.
  def(0x0079abe0, 1, 'u32', (R, t, k) => {
    const m = R.m;
    const E = R.sp;
    m.w32(u32(E - 4), t);
    save(R, u32(E - 4), 'ebx', 'ebp', 'esi', 'edi');
    m.w8(u32(E - 4), 0);
    if (i8(m.u8(u32(t + 8))) <= 0) return 0;                                                   // untested
    for (;;) {
      const e = u32(vat(R, u32(E - 0x1c), t, 0x1c, m.u32(u32(E - 4))));
      const a = m.u32(u32(e + 4));
      if (a !== 0 && u32(vat(R, u32(E - 0x18), a, 8)) === u32(k) &&
        (at(R, u32(E - 0x18), 0x00787aa0, e) & 0xff) !== 0) return 1;
      const b = (m.u8(u32(E - 4)) + 1) & 0xff;
      m.w8(u32(E - 4), b);
      if (!(i8(b) < i8(m.u8(u32(t + 8))))) return 0;
    }
  });
  // 00787aa0: the byte [this] is 7, 8 or 9 (eax 0/1)
  def(0x00787aa0, 0, 'u32', (R, t) => { const b = R.m.u8(t); return b === 7 || b === 8 || b === 9 ? 1 : 0; });
  // 0074fd10 (date passed by value: vftable, day | year << 16; ret 8): the
  // last of the word +0xb0 entries (vf +0x24 of +0xa8, from the end) whose
  // range (+4/+6 .. +0xc/+0xe) holds the date, else 0. SEH frame (handler
  // 00a76178, state 0).
  def(0x0074fd10, 2, 'u32', (R, t, _vt, d) => {
    const m = R.m;
    const E = R.sp;
    const done = seh(R, E, 0x00a76178);
    save(R, u32(E - 0xc), 'ebx', 'ebp', 'esi', 'edi');
    m.w32(u32(E - 4), 0);
    try {
      const day = i16(d), year = (d >>> 16) & 0xffff;
      for (let si = (m.u16(u32(t + 0xb0)) - 1) & 0xffff; i16(si) > -1; si = (si - 1) & 0xffff) {
        const r = u32(vat(R, u32(E - 0x24), u32(t + 0xa8), 0x24, si));
        const y0 = m.u16(u32(r + 6));
        if (!(year > y0 || (year === y0 && day >= i16(m.u16(u32(r + 4)))))) continue;
        const y1 = m.u16(u32(r + 0xe));
        if (year < y1 || (year === y1 && day <= i16(m.u16(u32(r + 0xc))))) return r;
      }
      return 0;
    } finally { done(); }
  });
  // 00651e20 (a, any; ret 8): in the list of the entry vf +0x20([a+8]) of
  // this+0x20, the first element (vf +0x24) set, with byte +4 clear and
  // (any set or byte +5 clear); else 0
  def(0x00651e20, 2, 'u32', (R, t, a, any) => {
    const m = R.m;
    const E = R.sp;
    if (a === 0) return 0;                                                                     // untested
    save(R, E, 'ebx', 'ebp', 'esi', 'edi');
    const S = u32(E - 0x18);
    const L = u32(t + 0x20);
    const key = m.u32(u32(a + 8));
    const n = m.i32(u32(m.u32(u32(vat(R, S, L, 0x20, key))) + 0x28));
    for (let i = 0; i < n; i++) {
      const c = m.u32(u32(vat(R, S, L, 0x20, key)));
      const e = u32(vat(R, S, u32(c + 0x20), 0x24, i));
      if (e === 0 || m.u8(u32(e + 4)) !== 0) continue;
      if ((any & 0xff) !== 0 || m.u8(u32(e + 5)) === 0) return e;
    }
    return 0;                                                                                  // untested
  });

  // 006dc7b0 (thiscall; side s, counts c (8 bytes, by position group), n1,
  // n2 (bytes), container k, entry x; ret 0x18), with the walk over the
  // following sides (0x006dc908) that game-matchday-b5.js leaves unported;
  // the first loop is the same as there. This replaces that registration
  // (see the hand-back). The walk: for each side o = 0074f520(...) after s
  // with no fixture today (007d71c0 on 00428120's manager, the game date
  // twice, o, 0, 0, 1), each player p of o's list +0x5c not vf +0x144:
  // ++*n2; with x and x's +4 the vf +0x74(s, the game date, x, E-9, 0) of p
  // must hold; then the byte E-0xa (left by the first loop's last player:
  // the walk does not set it) <= 0074f120(s): ++c[006dc5f0's group], ++*n1.
  // Frame: 0xc bytes of locals (E-4: k's vftable, E-8: this), four
  // registers; calls are entered at E-0x20 minus 4 per argument.
  def(0x006dc7b0, 6, 'u8', (R, t, s, c, n1, n2, k, x) => {
    const m = R.m;
    const E = R.sp;
    const S0 = u32(E - 0x20), S1 = u32(E - 0x24);
    const GD = 0x00d54f98;
    m.w8(n1, 0);
    m.w32(u32(E - 8), t);
    m.w8(n2, 0);
    m.w32(c, 0);
    m.w32(u32(c + 4), 0);
    m.w8(u32(E - 0xa), 0);
    const count = p => {
      const g = i8(at(R, S1, 0x006dc5f0, m.u32(u32(E - 8)), p));
      if (g >= 0) m.w8(u32(c + g), (m.u8(u32(c + g)) + 1) & 0xff);
      m.w8(n1, (m.u8(n1) + 1) & 0xff);
    };
    const xok = p => !(u32(x) !== 0 && m.u32(u32(x + 4)) !== 0) ||
      (vat(R, u32(E - 0x34), p, 0x74, s, GD, x, u32(E - 9), 0) & 0xff) !== 0;
    for (let i = 0; i16(i) < i16(m.u16(u32(s + 0x64))); i++) {
      const p = u32(vat(R, S1, u32(s + 0x5c), 0x24, u32(i)));
      if (p === 0) continue;
      m.w8(u32(E - 0xa), vat(R, S1, vbase(m, p), 0x28, 0) & 0xff);
      if ((vat(R, S0, vbase(m, p), 0x144) & 0xff) !== 0) {
        m.w32(u32(E - 4), m.u32(k));
        const r = u32(at(R, S0, 0x00722130, vbase(m, p)));
        vat(R, S1, k, 4, r);
        continue;
      }
      m.w8(n2, (m.u8(n2) + 1) & 0xff);
      if (!xok(p)) continue;
      const v = i8(m.u8(u32(E - 0xa)));
      if (m.u32(u32(s + 0x20)) === 0 && v < 0x10) continue;
      if (v > i8(at(R, S0, 0x0074f120, s))) continue;
      count(p);
    }
    if (u32(at(R, S0, 0x0074d2e0, s)) === 0) return 1;
    const o = u32(at(R, S0, 0x0074d2e0, s));
    if ((vat(R, S0, o, 0x1c) & 0xff) !== 0) return 1;
    let d = u32(at(R, S0, 0x0074f520, s));
    while (d !== 0) {
      const mgr = u32(at(R, S0, 0x00428120, null));
      if (u32(at(R, u32(E - 0x38), 0x007d71c0, mgr, GD, GD, d, 0, 0, 1)) === 0) {
        for (let i = 0; i16(i) < i16(m.u16(u32(d + 0x64))); i++) {
          const p = u32(vat(R, S1, u32(d + 0x5c), 0x24, u32(i)));
          if ((vat(R, S0, vbase(m, p), 0x144) & 0xff) !== 0) continue;
          m.w8(n2, (m.u8(n2) + 1) & 0xff);
          if (!xok(p)) continue;
          if (i8(m.u8(u32(E - 0xa))) > i8(at(R, S0, 0x0074f120, s))) continue;
          count(p);
        }
      }
      d = u32(at(R, S0, 0x0074f520, d));
    }
    return 1;
  });

  const api = { PORTS: P, SPEC };
  if (node && module.exports) module.exports = api;
  else root.CMGameDayMd3 = api;
})(this);
