// W2-CDE: 006cd820 and 006c1920, two checks the SHORTLIST_MAN step makes
// before a person is approached for a team, and the small functions under
// them, ported from cm0304.exe 4.1.5 by its disassembly (docs/game-day.md,
// W2-CDE).
//
//   006cd820  may the person be offered this deal now (thiscall on the
//             registry's transfer object; person, team, deal, byte *how;
//             ret 0x10)
//   006caf50  may the person be approached at all (cdecl)
//   006c6d40, 006c0820: the two ways of getting the person (at the end of
//             the contract; now), with their date and price
//   00809700  the league's limits for one more signing
//   006c1920  a lighter form of the same (person, team; ret 8), with
//   008086b0  the league's limits for the person
//   and their small callees.
//   0069a510 (~7 KB) belongs to another module; the ports stop at the
//   functions nobody ported yet (docs/game-day.md, W2-CDE).
//
// Conventions as in game-day-sco.js: a port is fn(R, ecx, ...stack
// arguments); E is its entry esp; callees are entered at the original's
// esp for the call with the callee-saved registers the original holds then.
// eax is followed in full (al-only writes keep the upper bytes). x87 runs
// at 53-bit precision (JS doubles); constants are read from .rdata by
// address. Branches the recorded calls do not take are marked "untested"
// (h(...) labels: the block's address).
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const B = node ? require('./game-rules-base.js') : root.CMGameRulesBase;
  const { at, vat, withRegs, saveReg } = B;

  const u32 = v => v >>> 0;
  const i16 = v => (v << 16) >> 16;
  const i8 = v => (v << 24) >> 24;
  const lo = (r, b) => u32((r & ~0xff) | (b & 0xff));
  const lo16 = (r, w) => u32((r & ~0xffff) | (w & 0xffff));
  // signed division toward zero (the compiler's multiply-and-shift forms)
  const div = (a, n) => Math.trunc((a | 0) / n) | 0;

  const P = {};
  const SPEC = {};
  function def(addr, args, ret, fn, extra) {
    P[addr] = fn;
    SPEC[addr] = Object.assign({ args, ret }, extra || {});
  }

  const C = (R, sp, regs, addr, ecx, ...args) => withRegs(R, regs, () => at(R, u32(sp), addr, ecx, ...args));
  const V = (R, sp, regs, obj, slot, ...args) => withRegs(R, regs, () => vat(R, u32(sp), u32(obj), slot, ...args));
  // the first virtual base of x: x + 4 + [[x+4] + 4]
  const vb = (m, x) => u32(x + 4 + m.u32(u32(m.u32(u32(x + 4)) + 4)));

  const DATE = 0x00d54f98, DATE_VT = 0x00ab53bc, TODAY = 0x00d54f9c;
  const TEB = 0x0efe0000;
  const REG_DEALS = 0x00d0d312, REG_VALUES = 0x00d0d30f;   // registry keys (bytes)

  // the branches taken (labels; read by src/test/game-day-cde.test.js)
  const HIT = new Set();
  const h = k => { HIT.add(k); };

  const dv = new DataView(new ArrayBuffer(8));
  function f64(m, a) {
    dv.setUint32(0, m.u32(u32(a)), true);
    dv.setUint32(4, m.u32(u32(a + 4)), true);
    return dv.getFloat64(0, true);
  }
  // _ftol (00a40030): toward zero, the low dword (the values here are small)
  const ftol = x => u32(Math.trunc(x));

  const eaxIn = R => (R.regs && R.regs.eax !== undefined && R.regs.eax !== null ? u32(R.regs.eax) : 0);

  // the SEH frame: -1 at E-4, the handler at E-8, the old head at E-0xc
  function seh(R, E, handler) {
    const m = R.m;
    m.w32(u32(E - 4), 0xffffffff);
    m.w32(u32(E - 8), handler);
    if (!m.segments.some(g => g.base === TEB)) return () => {};
    m.w32(u32(E - 0xc), m.u32(TEB));
    m.w32(TEB, u32(E - 0xc));
    return () => m.w32(TEB, m.u32(u32(E - 0xc)));
  }

  // 00420d80 / 00461390 (a later / earlier than b) with eax in full, as they
  // leave it: ax the word compared last (the year, or the day in the same
  // year), al the result; the upper word is eax at the call (a here)
  function dateCmp(R, sp, regs, addr, a, b) {
    const m = R.m;
    const al = C(R, sp, regs, addr, a, b);
    return lo(lo16(a, m.u16(u32(a + (m.u16(u32(a + 6)) !== m.u16(u32(b + 6)) ? 6 : 4)))), al);
  }

  // 00807590 (game-day-md3.js returns its al only) with eax in full: does
  // the league ask a permit for the person; entered at E, esi saved at E-4
  function permit(R, E, regs, t, person) {
    const m = R.m;
    return withRegs(R, regs, () => {
      m.w32(u32(E + 4), person);
      saveReg(R, u32(E - 4), 'esi');
      const a = m.u32(u32(t + 0x34));
      const n = a !== 0 ? m.u32(u32(a + 0xc)) : 0;
      if (n === 0 || m.u8(u32(t + 0x44)) === 0) return lo(a, 0);
      let eax = u32(V(R, E - 8, { esi: n }, m.u32(u32(n + 0x88)), 8));
      if (eax === 3) {
        eax = u32(C(R, E - 0xc, { esi: n }, 0x00722860, person, n));
        h('7590:3-' + (eax & 0xff));
        return lo(eax, (eax & 0xff) === 0 ? 1 : 0);
      }
      eax = u32(C(R, E - 0x14, { esi: n }, 0x00723440, person, n, 1, 1));
      h('7590:other-' + (eax & 0xff));
      return lo(eax, (eax & 0xff) === 0 ? 0 : 1);
    });
  }

  // ---- small callees -------------------------------------------------------

  // 0079a710 (thiscall on a list; x, a, b; ret 0xc): its vf 4 with x and
  // the four bytes a, 2, b, 0 (built at E-8)
  def(0x0079a710, 3, 'u32', (R, t, x, a, b) => {
    const m = R.m, E = R.sp;
    m.w8(u32(E - 8), a);
    m.w8(u32(E - 6), b);
    m.w8(u32(E - 5), 0);
    m.w8(u32(E - 7), 2);
    return u32(V(R, E - 0x14, {}, u32(t), 4, m.u32(u32(E - 8)), u32(x)));
  });
  // 00761d90 (thiscall on a person's base; x, a, b; ret 0xc): that on the
  // list of 00761720 (made when there is none); al = 1. Not reached
  // while 006dd820 stops at a club of the nation 0x31c (docs/game-day.md,
  // W2-CDE).
  def(0x00761d90, 3, 'u32', (R, t, x, a, b) => {
    const E = R.sp;
    t = u32(t);
    saveReg(R, u32(E - 4), 'esi');
    let eax = u32(C(R, E - 0xc, { esi: t }, 0x00761720, t, 1));
    if (eax !== 0) {
      const l = u32(C(R, E - 0x18, { esi: t }, 0x00761720, t, 0));
      eax = u32(C(R, E - 0x14, { esi: t }, 0x0079a710, l, x, a, b));
    }
    return lo(eax, 1);
  });

  // 007e4a80 (vf 0x10 of a club's list entry): al = 5, its kind
  def(0x007e4a80, 0, 'u32', R => lo(eaxIn(R), 5));

  // 00754ef0 (thiscall on a club): of its vf 0x34 (the manager's record)
  // with bit 0 of byte +0x62 and an object +0x50, that object's +0x13c;
  // else -1
  def(0x00754ef0, 0, 'u32', (R, t) => {
    const m = R.m;
    const x = u32(V(R, R.sp - 4, {}, u32(t), 0x34));
    if (x === 0 || (m.u8(u32(x + 0x62)) & 1) === 0) return 0xffffffff;
    const o = m.u32(u32(x + 0x50));
    h('4ef0:human');                                              // untested
    return o === 0 ? 0xffffffff : m.u32(u32(o + 0x13c));
  });

  // 00759730 (thiscall on a club; a, b; ret 8): the club's wage record
  // (00759330) asked for (a, b) by 007fded0 (not ported); al 1 without one.
  // esi saved at E-4.
  def(0x00759730, 2, 'u32', (R, t, a, b) => {
    const E = R.sp;
    t = u32(t);
    saveReg(R, u32(E - 4), 'esi');
    const x = u32(C(R, E - 8, { esi: t }, 0x00759330, t));
    if (x === 0) return 1;
    h('9730:record');                                             // untested
    return u32(C(R, E - 0x14, { esi: t, eax: x }, 0x007fded0, x, t, u32(a), u32(b)));
  });

  // 005237f0 (thiscall on a contract): al 1 when its end (+0x20, +0x22) is
  // the empty date (day 1 of 1900)
  def(0x005237f0, 0, 'u32', (R, t) => {
    const m = R.m;
    if (m.u16(u32(t + 0x22)) !== 0x76c) return lo(eaxIn(R), 0);
    return m.u16(u32(t + 0x20)) === 1 ? 1 : 0;
  });

  // 00764e80 (thiscall on a contract): the days it still runs times its
  // +0x10, over 7. SEH; the date at E-0x14, esi saved at E-0x18.
  def(0x00764e80, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const done = seh(R, E, 0x00a769a8);
    saveReg(R, u32(E - 0x18), 'esi');
    const d = u32(C(R, E - 0x20, { esi: t }, 0x00547b90, t, u32(E - 0x14)));
    const x = m.u32(u32(t + 0x10));
    m.w32(u32(E - 4), 0);
    const n = u32(C(R, E - 0x20, { esi: x }, 0x00975ee0, d, DATE));
    done();
    return u32(div(Math.imul(n, x), 7));
  });

  // 007635b0 (thiscall on a contract; a date out, person; ret 8): until
  // when the club keeps the person for itself: its end (+0x20) when it was
  // signed (+0x18) before the date of 009773e0(1, 10, 2001), else two
  // years after the signing, three for a person under 28 then (vf 0x28 at
  // the date +0x14). That date at E-8, esi saved at E-0xc.
  def(0x007635b0, 2, 'u32', (R, t, out, person) => {
    const m = R.m, E = R.sp;
    t = u32(t); out = u32(out);
    saveReg(R, u32(E - 0xc), 'esi');
    m.w32(u32(E - 8), DATE_VT);
    C(R, E - 0x20, { esi: t }, 0x009773e0, u32(E - 8), 1, 0xa, 0x7d1, 0);
    const y = m.u16(u32(t + 0x1a)), y0 = m.u16(u32(E - 2));
    if (y < y0 || (y === y0 && m.i16(u32(t + 0x18)) < m.i16(u32(E - 4)))) {
      h('35b0:old');
      m.w32(out, DATE_VT);
      m.w16(u32(out + 4), m.u16(u32(t + 0x20)));
      m.w16(u32(out + 6), m.u16(u32(t + 0x22)));
      return out;
    }
    const age = i8(V(R, E - 0x14, { esi: t }, u32(person), 0x28, u32(t + 0x14)));
    m.w16(u32(out + 4), m.u16(u32(t + 0x18)));
    m.w32(out, DATE_VT);
    m.w16(u32(out + 6), y + (age < 0x1c ? 3 : 2));
    h('35b0:' + (age < 0x1c ? 3 : 2));
    return out;
  });

  // 00764f50 (a contract's vf 0x5c; person; ret 4): al 1 when the person
  // (17 or more) is still kept (007635b0 later than today). A date at E-8;
  // esi, edi saved at E-0xc, E-0x10.
  def(0x00764f50, 1, 'u32', (R, t, person) => {
    const m = R.m, E = R.sp;
    t = u32(t); person = u32(person);
    saveReg(R, u32(E - 0xc), 'esi');
    if (m.u16(u32(t + 0x22)) === 0x76c && m.u16(u32(t + 0x20)) === 1) { h('4f50:empty'); return lo(eaxIn(R), 0); }   // untested
    saveReg(R, u32(E - 0x10), 'edi');
    const rg = { esi: t, edi: person };
    let eax = u32(V(R, E - 0x18, rg, person, 0x28, 0));
    if (i8(eax) < 0x11) { h('4f50:young'); return lo(eax, 0); }
    eax = u32(C(R, E - 0x1c, rg, 0x007635b0, t, u32(E - 8), person));
    const y = m.u16(u32(eax + 6)), ty = m.u16(TODAY + 2);
    if (y === ty) h('4f50:this-year');
    return lo(eax, y > ty || (y === ty && m.i16(u32(eax + 4)) > m.i16(TODAY)) ? 1 : 0);
  });

  // ---- the counting tests (cdecl; a player, a club, a flag byte) -----------

  // 007295b0: with the flag: the club is the player's (vf 0x98 of its base)
  // and vf 0x68 is set; without: there is a player. esi saved at E-4.
  def(0x007295b0, 3, 'u32', (R, _, p, club, flag) => {
    const E = R.sp;
    p = u32(p); club = u32(club);
    if ((flag & 0xff) === 0) return p !== 0 ? 1 : 0;
    saveReg(R, u32(E - 4), 'esi');
    if (p === 0) { h('95b0:none'); return 0; }                    // untested
    if (u32(V(R, E - 8, { esi: p }, vb(R.m, p), 0x98)) !== club) return 0;
    if ((V(R, E - 8, { esi: p }, p, 0x68) & 0xff) === 0) return 0;
    h('95b0:68');
    return 1;
  });
  // 00729570 (cdecl; a player, a club): 1 when the player needs a permit in
  // the club's nation (00722860 al 0), else 0
  def(0x00729570, 2, 'u32', (R, _, p, club) => {
    const m = R.m, E = R.sp;
    p = u32(p);
    if (p === 0) { h('9570:none'); return 0; }                    // untested
    const n = m.u32(u32(u32(club) + 0x9c));
    m.w32(u32(E - 4), n);
    const b = u32(C(R, E - 8, {}, 0x007ce5c0, vb(m, p)));
    return (C(R, E - 8, {}, 0x00722860, b, n) & 0xff) === 0 ? 1 : 0;
  });
  // 007296c0 (cdecl; a player, a club): 1 when the player is a foreigner at
  // the club (00723690 with both flags), else 0
  def(0x007296c0, 2, 'u32', (R, _, p, club) => {
    const m = R.m, E = R.sp;
    p = u32(p); club = u32(club);
    if (p === 0) { h('96c0:none'); return 0; }                    // untested
    m.w32(u32(E - 4), 1);
    m.w32(u32(E - 8), 1);
    m.w32(u32(E - 0xc), club);
    const b = u32(C(R, E - 0x10, {}, 0x007ce5c0, vb(m, p)));
    return (C(R, E - 0x10, {}, 0x00723690, b, club, 1, 1) & 0xff) !== 0 ? 1 : 0;
  });

  // 00729600, 00729660: that, and the player's team (00723c90) is of the
  // club's nation +0x9c / of another. esi, edi saved at E-4, E-8.
  const nationTest = same => (R, _, p, club, flag) => {
    const E = R.sp;
    p = u32(p); club = u32(club);
    saveReg(R, u32(E - 4), 'esi');
    saveReg(R, u32(E - 8), 'edi');
    const rg = { esi: p, edi: club };
    let eax = u32(flag);
    if ((flag & 0xff) !== 0) {
      eax = u32(C(R, E - 0x18, rg, 0x007295b0, null, p, club, u32(flag)));
      if ((eax & 0xff) === 0) return lo(eax, 0);
    }
    eax = u32(C(R, E - 0xc, rg, 0x00723c90, vb(R.m, p)));
    if (eax === 0) return 0;
    if (club === 0) return lo(eax, 0);
    const n = R.m.u32(u32(club + 0x9c));
    eax = u32(C(R, E - 0xc, { esi: p, edi: n }, 0x0074d2f0, eax));
    h('9600:' + (eax === n ? 1 : 0));
    return lo(eax, (eax === n) === same ? 1 : 0);
  };
  def(0x00729600, 3, 'u32', nationTest(true));
  def(0x00729660, 3, 'u32', nationTest(false));

  // 008067b0 (person, team, another team; ret 0xc; ecx not read): al 1 when
  // the person counts as a signing from abroad: the team's nation (byte
  // +0xa5 2) asks a permit (00722860), the person is not injured long (vf
  // 0x50) and the other team is of another nation. edi, esi saved at E-4,
  // E-8.
  def(0x008067b0, 3, 'u32', (R, _, person, team, from) => {
    const m = R.m, E = R.sp;
    person = u32(person); team = u32(team); from = u32(from);
    const r0 = R.regs || {};
    saveReg(R, u32(E - 4), 'edi');
    let edi = team, esi = person, eax = eaxIn(R);
    const no = l => { h('67b0:' + l); return lo(eax, 0); };
    if (team === 0) return no('no-team');                         // untested
    if (m.u8(u32(team + 0x24)) === 1) return no('team-1');        // untested
    saveReg(R, u32(E - 8), 'esi');
    esi = r0.esi;
    const rg = () => ({ edi, esi, eax });
    eax = u32(C(R, E - 0xc, rg(), 0x0074d2f0, team));
    if (m.u8(u32(eax + 0xa5)) === 2) {
      const n = eax = u32(C(R, E - 0xc, rg(), 0x0074d2f0, team));
      esi = person;
      eax = u32(C(R, E - 0x10, rg(), 0x00722860, person, n));
      if ((eax & 0xff) !== 0) return no('no-permit');
    } else {
      h('67b0:foreign');                                          // untested
      esi = person;
      eax = u32(C(R, E - 0x18, rg(), 0x00723610, person, team, 1, 1));
      m.w8(u32(E + 4), eax);                                      // (kept, not looked at)
    }
    const player = () => (eax = u32(C(R, E - 0xc, rg(), 0x007220f0, person)));
    if (player() !== 0) {
      player();
      eax = u32(V(R, E - 0x14, rg(), eax, 0x50, 0, 0));
      if ((eax & 0xff) !== 0) return no('50');
    }
    if (player() === 0) return no('no-player');                   // untested
    esi = from;
    if (from === 0) return no('no-from');                         // untested
    eax = lo(eax, m.u8(u32(from + 0x24)));
    if ((eax & 0xff) !== 0) return no('from-kind');               // untested
    eax = u32(C(R, E - 0xc, rg(), 0x0074d2f0, team));
    edi = eax;
    eax = u32(C(R, E - 0xc, rg(), 0x0074d2f0, from));
    if (edi === eax) return no('same');
    h('67b0:abroad');
    return lo(eax, 1);
  });

  // 00722d10 (thiscall on a person): +8 of the contract (vf 0xdc), or 0
  def(0x00722d10, 0, 'u32', (R, t) => {
    const c = u32(V(R, R.sp - 4, {}, u32(t), 0xdc));
    return c === 0 ? 0 : R.m.u32(u32(c + 8));
  });

  // 00796b40 (thiscall): the person of index +4 (004d48e0), 0 for -1
  def(0x00796b40, 0, 'u32', (R, t) => {
    const m = R.m, x = m.u32(u32(t + 4));
    if (x === 0xffffffff) return 0;
    return u32(C(R, R.sp - 8, { eax: x }, 0x004d48e0, m.u32(0x00d54efc), x));
  });

  // 0075ba00 (thiscall on a nation): al = its kind (vf 8) is 0x308
  def(0x0075ba00, 0, 'u32', (R, t) => {
    const k = u32(V(R, R.sp - 4, {}, u32(t), 8));
    return lo(k, k === 0x308 ? 1 : 0);
  });

  // 006c2aa0 (thiscall on a nation): al = the byte +0x4a of [[vf 0x20(1) +
  // 0x28] + 0x4c], 1 when the chain is broken. Once only (bit 0 of
  // 00d53e34) the registry's 00d0d312 object goes to 00d53e30. SEH; esi
  // saved at E-0x10.
  def(0x006c2aa0, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const done = seh(R, E, 0x00a6cafe);
    saveReg(R, u32(E - 0x10), 'esi');
    let eax = 0;
    const rg = () => ({ esi: t, eax });
    if ((m.u8(0x00d53e34) & 1) === 0) {
      h('2aa0:first');                                            // untested
      m.w32(0x00d53e34, m.u32(0x00d53e34) | 1);
      m.w32(u32(E - 4), 0);
      eax = u32(C(R, E - 0x18, rg(), 0x009824d0, null, m.u8(REG_DEALS)));
      m.w32(0x00d53e30, eax);
      m.w32(u32(E - 4), 0xffffffff);
    }
    const o = () => (eax = u32(V(R, E - 0x18, rg(), t, 0x20, 1)));
    let r = null;
    if (o() !== 0 && m.u32(u32(o() + 0x28)) !== 0) {
      eax = m.u32(u32(m.u32(u32(o() + 0x28)) + 0x4c));
      if (eax !== 0) r = lo(eax, m.u8(u32(eax + 0x4a)));
    }
    if (r === null) { h('2aa0:none'); r = lo(eax, 1); }           // untested
    done();
    return r;
  });

  // 006c2310 (two nations; ret 8): al 1 when both kinds (vf 8, asked again
  // for each test) are of the group below. esi, edi saved at E-4, E-8.
  const GROUP = [0x2fd, 0x319, 0x321, 0x311, 0x315];
  def(0x006c2310, 2, 'u32', (R, t, a, b) => {
    const E = R.sp;
    a = u32(a); b = u32(b);
    saveReg(R, u32(E - 4), 'esi');
    saveReg(R, u32(E - 8), 'edi');
    if (a === 0 || b === 0) { h('2310:none'); return lo(eaxIn(R), 0); }   // untested
    let eax = 0;
    const inG = x => GROUP.some(g => (eax = u32(V(R, E - 0xc, { esi: a, edi: b }, x, 8))) === g);
    if (!inG(a)) return lo(eax, 0);
    if (!inG(b)) { h('2310:one'); return lo(eax, 0); }            // untested
    h('2310:both');                                               // untested
    return lo(eax, 1);
  });

  // 006c3ec0 (thiscall; person, contract, team; ret 0xc): al 1 when a fee
  // is due at the contract's end: the contract's club (vf 0x18 set) is in
  // a nation of the group with the team's (006c2310) and the person is
  // under 24 (vf 0x28(0)), or that nation's kind is 0x317. esi, edi saved
  // at E-4, E-8.
  def(0x006c3ec0, 3, 'u32', (R, t, person, con, team) => {
    const m = R.m, E = R.sp;
    t = u32(t); person = u32(person); con = u32(con); team = u32(team);
    saveReg(R, u32(E - 4), 'esi');
    saveReg(R, u32(E - 8), 'edi');
    let eax = eaxIn(R), esi = con;
    const rg = () => ({ esi, edi: t, eax });
    const club = m.u32(u32(con + 8));
    if (club === 0) { h('3ec0:no-club'); return lo(eax, 0); }     // untested
    eax = u32(V(R, E - 0xc, rg(), club, 0x18));
    if ((eax & 0xff) === 0) { h('3ec0:18'); return lo(eax, 0); }  // untested
    esi = club;
    eax = u32(V(R, E - 0x10, rg(), person, 0x28, 0));
    if (i8(eax) < 0x18) {
      const n = m.u32(u32(esi + 0x9c));
      eax = n;
      m.w32(u32(E - 0xc), n);
      eax = u32(C(R, E - 0x10, rg(), 0x0074d2f0, team));
      eax = u32(C(R, E - 0x14, rg(), 0x006c2310, t, eax, n));
      if ((eax & 0xff) !== 0) { h('3ec0:group'); return lo(eax, 1); }     // untested
    }
    const n = m.u32(u32(esi + 0x9c));
    if (n === 0) { h('3ec0:no-nation'); return lo(eax, 0); }      // untested
    eax = u32(V(R, E - 0xc, rg(), n, 8));
    if (eax === 0x317) { h('3ec0:317'); return lo(eax, 1); }
    return lo(eax, 0);
  });

  // 0067ff50 (thiscall on a player; a club, a flag byte; ret 8): the fee
  // for the person out of contract (0 for none): in a nation of kind 0x317
  // the contract's +0x10 by the age; else, under 24 and a player, a third
  // of 0067e930 (the value; not ported), the wage by 0x9c and the club's
  // 00754570 times a third of (the id mod 200 + vf 8 + vf 4), between 5000
  // and 3000000. ebx, esi, edi saved at E-4 .. E-0xc, ebp at E-0x10.
  def(0x0067ff50, 2, 'u32', (R, t, club, flag) => {
    const m = R.m, E = R.sp;
    t = u32(t); club = u32(club);
    const r0 = R.regs || {};
    saveReg(R, u32(E - 4), 'ebx');
    saveReg(R, u32(E - 8), 'esi');
    saveReg(R, u32(E - 0xc), 'edi');
    let ebx = r0.ebx, edi = r0.edi, ebp = r0.ebp, esi = t, eax = 0;
    const rg = () => ({ ebx, ebp, esi, edi, eax });
    const p = () => vb(m, t);
    eax = u32(V(R, E - 0x14, rg(), p(), 0x28, 0));
    const bl = i8(eax);
    if (ebx !== undefined && ebx !== null) ebx = lo(ebx, bl);
    eax = u32(V(R, E - 0x10, rg(), p(), 0xdc));
    const con = edi = eax;
    if (con === 0) { h('ff50:no-contract'); return 0; }           // untested
    saveReg(R, u32(E - 0x10), 'ebp');
    ebp = club;
    const n = club !== 0 ? m.u32(u32(club + 0x9c)) : 0;
    if (n !== 0 && (eax = u32(V(R, E - 0x14, rg(), n, 8))) === 0x317) {
      h('ff50:317');
      eax = u32(C(R, E - 0x1c, rg(), 0x00762880, con, DATE, 1));
      if (i16(eax) >= 0xc8) return 0;
      const k = bl < 0x15 ? 0x208 : bl < 0x18 ? 0x1a0 : bl < 0x1b ? 0x104 : bl < 0x1e ? 0x9c : bl < 0x23 ? 0x34 : 0;
      return k === 0 ? 0 : u32(Math.imul(m.u32(u32(con + 0x10)), k));
    }
    if ((flag & 0xff) !== 0) {
      eax = u32(C(R, E - 0x14, rg(), 0x005237f0, con));
      if ((eax & 0xff) === 0) { h('ff50:running'); return 0; }
    }
    if (club === 0) { h('ff50:no-club'); return 0; }              // untested
    if (bl >= 0x18) { h('ff50:24'); return 0; }                   // untested
    eax = u32(V(R, E - 0x14, rg(), p(), 0x9c));
    eax = u32(C(R, E - 0x18, rg(), 0x00722520, null, eax));
    if ((eax & 0xff) === 0) { h('ff50:no-player'); return 0; }    // untested
    m.w32(u32(E - 0x14), 0);
    m.w32(u32(E - 0x18), 0xffffffff);
    m.w32(u32(E - 0x1c), 1);
    eax = u32(C(R, E - 0x20, rg(), 0x00723c90, p()));
    eax = u32(C(R, E - 0x20, rg(), 0x0074d2e0, eax));
    eax = u32(C(R, E - 0x24, rg(), 0x0067e930, t, eax, 1, 0xffffffff, 0));
    ebx = u32(Math.imul(m.u32(u32(con + 0x10)), 0x9c));
    ebp = eax;
    eax = u32(V(R, E - 0x14, rg(), p(), 8));
    edi = u32((eax | 0) % 0xc8);
    eax = u32(V(R, E - 0x14, rg(), t, 8));
    edi = u32(edi + i16(eax));
    eax = u32(V(R, E - 0x14, rg(), t, 4));
    edi = u32(edi + i16(eax));
    esi = u32(div(edi, 3));
    eax = u32(C(R, E - 0x14, rg(), 0x00754570, club));
    const x = div(Math.imul(i16(eax), esi) + ebx + ebp, 3);
    if (x < 0x1388) { h('ff50:min'); return 0x1388; }             // untested
    if (x > 0x2dc6c0) { h('ff50:max'); return 0x2dc6c0; }         // untested
    return u32(x);
  });

  // 0076bed0 (thiscall on a player): the share of the last 16 matches
  // played: the word +0x34 moved on by the nation's count (vf 0x60, +0x148)
  // since +0x36, its bits times 100 times [00beebe0], to an integer. ecx at
  // E-4, ebx, esi, edi saved at E-8 .. E-0x10.
  def(0x0076bed0, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const r0 = R.regs || {};
    m.w32(u32(E - 4), t);
    saveReg(R, u32(E - 8), 'ebx');
    saveReg(R, u32(E - 0xc), 'esi');
    saveReg(R, u32(E - 0x10), 'edi');
    const rg = { ebx: r0.ebx === undefined || r0.ebx === null ? undefined : lo(r0.ebx, 0), esi: t, edi: 1 };
    if (u32(V(R, E - 0x14, rg, vb(m, t), 0x60)) === 0) { h('bed0:none'); return 0; } // untested
    const now = m.u16(u32(u32(V(R, E - 0x14, rg, vb(m, t), 0x60)) + 0x148));
    const d = i16(now - m.u16(u32(t + 0x36)));
    if (d >= 0x10) m.w16(u32(t + 0x34), 0);
    else if (d !== 0) {
      const k = d & 0x1f;
      m.w16(u32(t + 0x34), k > 15 ? 0 : (m.u16(u32(t + 0x34)) << k) & 0xffff);
    }
    m.w16(u32(t + 0x36), now);
    let n = 0;
    for (let w = m.u16(u32(t + 0x34)); w !== 0; w >>>= 1) n += w & 1;
    m.w32(u32(E - 4), n * 0x64);
    h('bed0:share');
    return ftol(n * 0x64 * f64(m, 0x00beebe0));
  });

  // 006c47b0 (thiscall; a person or 0; ret 4): the element of the list
  // +0x490 (count +0x498) whose +0 is the person's +8 (-1 without one),
  // or 0. ebx, ebp, esi, edi saved at E-4 .. E-0x10.
  def(0x006c47b0, 1, 'u32', (R, t, p) => {
    const m = R.m, E = R.sp;
    t = u32(t); p = u32(p);
    saveReg(R, u32(E - 4), 'ebx');
    saveReg(R, u32(E - 8), 'ebp');
    saveReg(R, u32(E - 0xc), 'esi');
    saveReg(R, u32(E - 0x10), 'edi');
    if (p === 0) h('47b0:none');                                  // untested
    const id = p !== 0 ? m.u32(u32(p + 8)) : 0xffffffff;
    const n = m.i32(u32(t + 0x498));
    for (let i = 0; i < n; i++) {
      const e = u32(V(R, E - 0x18, { ebx: id, ebp: n, esi: i, edi: u32(t + 0x490) }, u32(t + 0x490), 0x24, i));
      if (m.u32(e) === id) return e;
    }
    h('47b0:not-found');                                          // untested
    return 0;
  });

  // 006c5250 (cdecl; team, person): al 1 when the person's vf 0x4c accepts
  // the team's club, or the person may move by the league's dates (its
  // 00806b70 not after today) and the entry of 006c47b0 is 28 days old. The
  // registry object at E-8 (the date buffer after); esi, edi, ebx, ebp
  // saved at E-0xc .. E-0x18.
  def(0x006c5250, 2, 'u32', (R, _, team, person) => {
    const m = R.m, E = R.sp;
    team = u32(team); person = u32(person);
    const r0 = R.regs || {};
    saveReg(R, u32(E - 0xc), 'esi');
    let eax = 0, ebx = r0.ebx, ebp = r0.ebp, esi = r0.esi, edi = r0.edi;
    const rg = () => ({ ebx, ebp, esi, edi, eax });
    eax = u32(C(R, E - 0x14, rg(), 0x009824d0, null, m.u8(REG_DEALS)));
    const reg = eax;
    esi = team;
    m.w32(u32(E - 8), reg);
    if (team === 0) { h('5250:no-team'); return lo(eax, 0); }     // untested
    saveReg(R, u32(E - 0x10), 'edi');
    edi = person;
    if (person === 0) { h('5250:no-person'); return lo(eax, 0); } // untested
    eax = u32(C(R, E - 0x14, rg(), 0x00722050, person));
    if (eax === 0) { h('5250:no-player'); return 0; }             // untested
    eax = u32(C(R, E - 0x14, rg(), 0x0074d2e0, team));
    if (eax === 0) { h('5250:no-club'); return 0; }               // untested
    saveReg(R, u32(E - 0x14), 'ebx');
    saveReg(R, u32(E - 0x18), 'ebp');
    ebx = eax = u32(C(R, E - 0x1c, rg(), 0x00722050, person));
    ebp = m.u32(ebx);
    eax = u32(C(R, E - 0x1c, rg(), 0x0074d2e0, team));
    eax = u32(V(R, E - 0x20, rg(), ebx, 0x4c, eax));
    if ((eax & 0xff) !== 0) { h('5250:4c'); return lo(eax, 1); }  // untested
    ebx = reg;
    eax = u32(C(R, E - 0x20, rg(), 0x006c02f0, reg, team));
    if (eax === 0) { h('5250:no-league'); return 0; }             // untested
    eax = u32(C(R, E - 0x38, rg(), 0x00806b70, eax, u32(E - 8), team, person, 0, 0, 0, 0));
    eax = dateCmp(R, E - 0x20, rg(), 0x00420d80, eax, DATE);
    if ((eax & 0xff) !== 0) { h('5250:later'); return lo(eax, 0); }       // untested
    eax = u32(C(R, E - 0x20, rg(), 0x006c47b0, reg, person));
    if (eax === 0) { h('5250:no-entry'); return 0; }              // untested
    m.w32(u32(E - 0x1c), DATE);
    eax = u32(C(R, E - 0x24, rg(), 0x009762d0, u32(eax + 8), 0x1c));
    eax = dateCmp(R, E - 0x20, rg(), 0x00461390, eax, DATE);
    return lo(eax, (eax & 0xff) !== 0 ? 0 : 1);
  });

  // 006c7fe0 (thiscall on the transfer object; person, team; ret 8): al 1
  // when an offer of the person's list (vf 0xfc; the cursor +0xc kept in
  // the argument's slot and put back) that is open (00719d10 = 0), for
  // somebody else, has the team (00719ff0). ebx, ebp, edi, esi saved at
  // E-4 .. E-0x10.
  def(0x006c7fe0, 2, 'u32', (R, t, person, team) => {
    const m = R.m, E = R.sp;
    t = u32(t); person = u32(person); team = u32(team);
    const r0 = R.regs || {};
    saveReg(R, u32(E - 4), 'ebx');
    saveReg(R, u32(E - 8), 'ebp');
    saveReg(R, u32(E - 0xc), 'edi');
    let esi = r0.esi, edi = r0.edi, eax = 0;
    const rg = () => ({ ebx: t, ebp: person, esi, edi, eax });
    const l = edi = eax = u32(V(R, E - 0x10, rg(), person, 0xfc));
    if (l === 0) { h('7fe0:none'); return 0; }                    // untested
    m.w32(u32(E + 4), m.u32(u32(l + 0xc)));
    m.w32(u32(l + 0xc), m.u32(u32(l + 4)));
    saveReg(R, u32(E - 0x10), 'esi');
    const end = () => m.w32(u32(l + 0xc), m.u32(u32(E + 4)));
    for (;;) {
      eax = m.u32(u32(l + 0xc));
      if (eax === 0) break;
      const x = m.u32(eax);
      eax = m.u32(u32(eax + 4));
      m.w32(u32(l + 0xc), eax);
      if (x === 0) break;
      eax = m.u32(x);
      if ((eax | 0) < 0 || (eax | 0) >= m.i32(u32(t + 0x10))) { h('7fe0:range'); continue; }      // untested
      esi = eax = u32(V(R, E - 0x18, rg(), u32(t + 8), 0x24, eax));
      if (esi === 0) { h('7fe0:no-offer'); continue; }            // untested
      eax = u32(C(R, E - 0x14, rg(), 0x00719d10, esi));
      if ((eax & 0xff) !== 0) continue;
      h('7fe0:open');
      if (m.u32(u32(esi + 4)) === person) continue;
      eax = u32(C(R, E - 0x14, rg(), 0x00719ff0, esi));
      if (eax !== team) continue;
      end();
      return lo(m.u32(u32(E + 4)), 1);
    }
    end();
    return lo(eax, 0);
  });

  // 007563f0 (thiscall on a club; person, team or 0; ret 8): the entry of
  // the club's list +0xdc (count word +0xe4) of kind 4 (vf 0x10) for the
  // person (00796b40) and the team's club (+0xc); entries past their date
  // are removed on the way. ecx at E-4, ebx .. edi saved at E-8 .. E-0x14.
  def(0x007563f0, 2, 'u32', (R, t, person, team) => {
    const m = R.m, E = R.sp;
    t = u32(t); person = u32(person); team = u32(team);
    const r0 = R.regs || {};
    m.w32(u32(E - 4), t);
    saveReg(R, u32(E - 8), 'ebx');
    saveReg(R, u32(E - 0xc), 'ebp');
    saveReg(R, u32(E - 0x10), 'esi');
    saveReg(R, u32(E - 0x14), 'edi');
    const l = u32(t + 0xdc);
    let edi = 0, esi = r0.esi;
    const rg = () => ({ ebx: l, ebp: team, esi, edi });
    if (m.i16(u32(t + 0xe4)) <= 0) return 0;
    do {
      esi = u32(V(R, E - 0x1c, rg(), l, 0x24, edi));
      if ((V(R, E - 0x18, rg(), esi, 0x10) & 0xff) === 4) {
        const y = m.u16(u32(esi + 0x16)), ty = m.u16(TODAY + 2);
        if (y < ty || (y === ty && m.i16(u32(esi + 0x14)) < m.i16(TODAY))) {
          h('63f0:past');                                         // untested
          V(R, E - 0x24, rg(), l, 0x10, edi, 1, 1);
          edi = u32(edi - 1);
        } else if (u32(C(R, E - 0x18, rg(), 0x00796b40, esi)) === person &&
          (team === 0 || m.u32(u32(esi + 0xc)) === m.u32(u32(team + 0x1c)))) { h('63f0:found'); return esi; } // untested
      }
      edi = u32(edi + 1);
    } while (i16(edi) < m.i16(u32(t + 0xe4)));
    return 0;
  });

  // ---- the league's limits (objects reached by 006c02f0) --------------------

  // the entries of the list at o (count byte n at o + 8), by vf 0x24; the
  // index is the low byte of the dword at slot
  function* entries(R, sp, regs, o, slot) {
    const m = R.m;
    let i = 0;
    m.w8(slot, 0);
    while (i8(i) < m.i8(u32(o + 8))) {
      yield u32(V(R, sp, typeof regs === 'function' ? regs(i) : regs, o, 0x24, m.u32(slot)));
      i = (i + 1) & 0xff;
      m.w8(slot, i);
    }
  }

  // 00807910, 008079d0 (thiscall; a competition; ret 4): the rule of the
  // list +0x10 with byte +0 0, the competition +8 (or none) and byte +4 1 /
  // 2, or 0. ecx at E-4, ebx .. edi saved at E-8 .. E-0x14.
  const limitFor = kind => (R, t, comp) => {
    const m = R.m, E = R.sp;
    t = u32(t); comp = u32(comp);
    const r0 = R.regs || {};
    m.w32(u32(E - 4), t);
    saveReg(R, u32(E - 8), 'ebx');
    saveReg(R, u32(E - 0xc), 'ebp');
    saveReg(R, u32(E - 0x10), 'esi');
    saveReg(R, u32(E - 0x14), 'edi');
    const rg = i => ({ ebx: lo(r0.ebx || 0, i), ebp: comp, esi: u32(t + 0x10), edi: t });
    for (const e of entries(R, E - 0x1c, rg, u32(t + 0x10), u32(E - 4))) {
      if (m.u8(e) !== 0) continue;
      const c = m.u32(u32(e + 8));
      if ((c === comp || c === 0) && m.u8(u32(e + 4)) === kind) { h('7910:found-' + kind); return e; }     // untested
    }
    return 0;
  };
  def(0x00807910, 1, 'u32', limitFor(1));
  def(0x008079d0, 1, 'u32', limitFor(2));

  // 00807be0 (thiscall; a kind byte; ret 4): the rule of the list +0x3c
  // whose byte +0 is the kind, or 0. ecx at E-4, ebx, esi, edi saved at
  // E-8 .. E-0x10.
  def(0x00807be0, 1, 'u32', (R, t, kind) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const r0 = R.regs || {};
    m.w32(u32(E - 4), t);
    saveReg(R, u32(E - 8), 'ebx');
    saveReg(R, u32(E - 0xc), 'esi');
    saveReg(R, u32(E - 0x10), 'edi');
    const rg = i => ({ ebx: lo(r0.ebx || 0, i), esi: u32(t + 0x3c), edi: t });
    for (const e of entries(R, E - 0x18, rg, u32(t + 0x3c), u32(E - 4))) {
      if (m.u8(e) === (kind & 0xff)) return e;
    }
    return 0;
  });

  // 00809400 (thiscall; a record, a kind byte; ret 8): the record's date =
  // today + 14 / today + 30 / 00435240 by the byte +1 of the rule
  // (00807be0), its byte +8 = 0x15, a day later when 00435020 says no; the
  // rule's three dwords at +0xc. A date at E-0xc, esi, edi saved at E-0x10,
  // E-0x14.
  def(0x00809400, 2, 'u32', (R, t, rec, kind) => {
    const m = R.m, E = R.sp;
    rec = u32(rec);
    const r0 = R.regs || {};
    saveReg(R, u32(E - 0x10), 'esi');
    saveReg(R, u32(E - 0x14), 'edi');
    let eax = u32(kind);
    const e = eax = u32(C(R, E - 0x1c, Object.assign({}, r0, { eax }), 0x00807be0, u32(t), u32(kind)));
    if (rec === 0 || e === 0) { h('9400:none'); return eax; }     // untested
    const rg = () => ({ esi: rec, edi: e, eax });
    const copy = () => {
      m.w16(u32(rec + 6), m.u16(u32(eax + 6)));
      m.w16(u32(rec + 4), m.u16(u32(eax + 4)));
      m.w8(u32(rec + 8), m.u8(u32(eax + 8)));
    };
    const k = m.u8(u32(e + 1));
    h('9400:kind-' + k);
    if (k < 2) {
      eax = u32(C(R, E - 0x20, rg(), 0x00995c20, DATE, u32(E - 0xc), k === 0 ? 0xe : 0x1e));
      copy();
    } else if (k === 2) eax = u32(C(R, E - 0x1c, rg(), 0x00435240, rec, DATE));
    m.w8(u32(rec + 8), 0x15);
    eax = u32(C(R, E - 0x1c, rg(), 0x00435020, rec, DATE));
    if ((eax & 0xff) === 0) {
      h('9400:next-day');                                         // untested
      eax = u32(C(R, E - 0x20, rg(), 0x00995c20, rec, u32(E - 0xc), 1));
      copy();
    }
    for (const o of [0, 4, 8]) m.w32(u32(rec + 0xc + o), m.u32(u32(e + o)));
    return m.u32(e);
  });

  // 00755de0 (thiscall on a club; a test or 0; ret 4): ax = how many of the
  // people of the club's teams (list +0x58, each its list +0x5c) pass the
  // test(person, club), those on loan elsewhere (vf 0x6c set, their team
  // not 00723c90's but vf 0x90's) not counted. The count at E-0xd, the
  // team's index at E-0xc (low byte), this at E-8, the people's count at
  // E-4; esi, ebx, ebp, edi saved at E-0x14 .. E-0x20.
  def(0x00755de0, 1, 'u32', (R, t, fn) => {
    const m = R.m, E = R.sp;
    t = u32(t); fn = u32(fn);
    const r0 = R.regs || {};
    saveReg(R, u32(E - 0x14), 'esi');
    let eax = lo(eaxIn(R), 0);
    m.w32(u32(E - 8), t);
    m.w8(u32(E - 0xd), 0);
    m.w8(u32(E - 0xc), 0);
    if (m.i8(u32(t + 0x60)) <= 0) { h('5de0:none'); return lo16(eax, 0); }        // untested
    saveReg(R, u32(E - 0x18), 'ebx');
    saveReg(R, u32(E - 0x1c), 'ebp');
    saveReg(R, u32(E - 0x20), 'edi');
    let ebx = r0.ebx, ebp = r0.ebp, esi = t, edi = r0.edi;
    const rg = () => ({ ebx, ebp, esi, edi, eax });
    do {
      eax = u32(V(R, E - 0x28, rg(), u32(t + 0x58), 0x24, m.u32(u32(E - 0xc))));
      const team = edi = eax;
      const n = m.u16(u32(team + 0x64));
      m.w32(u32(E - 4), n);
      ebp = 0;
      eax = n;
      if (i16(n) > 0) {
        ebx = u32(team + 0x5c);
        do {
          const p = esi = eax = u32(V(R, E - 0x28, rg(), ebx, 0x24, ebp));
          eax = u32(V(R, E - 0x24, rg(), p, 0x6c));
          let skip = false;
          if ((eax & 0xff) !== 0) {
            h('5de0:6c');                                         // untested
            eax = u32(C(R, E - 0x24, rg(), 0x00723c90, vb(m, p)));
            if (eax !== team) {
              eax = u32(V(R, E - 0x24, rg(), vb(m, p), 0x90));
              skip = eax === team;
            }
          }
          if (!skip) {
            if (fn !== 0) {
              eax = u32(C(R, E - 0x2c, rg(), fn, null, p, m.u32(u32(E - 8))));
              skip = (eax & 0xff) === 0;
            }
            if (!skip) m.w8(u32(E - 0xd), m.u8(u32(E - 0xd)) + 1);
          }
          ebp = u32(ebp + 1);
        } while (i16(ebp) < i16(m.u16(u32(E - 4))));
        esi = m.u32(u32(E - 8));
      }
      const k = (m.u8(u32(E - 0xc)) + 1) & 0xff;
      eax = lo(eax, k);
      m.w8(u32(E - 0xc), k);
    } while (m.i8(u32(E - 0xc)) < m.i8(u32(t + 0x60)));
    return lo16(eax, m.i8(u32(E - 0xd)));
  });

  // 00755ec0 (thiscall on a club; a test or 0; ret 4): the same without the
  // loans, the test (person, club, 1). The count at E-9, the index at E-8,
  // this at E-4; edi, ebx, ebp, esi saved at E-0x10 .. E-0x1c.
  def(0x00755ec0, 1, 'u32', (R, t, fn) => {
    const m = R.m, E = R.sp;
    t = u32(t); fn = u32(fn);
    const r0 = R.regs || {};
    saveReg(R, u32(E - 0x10), 'edi');
    let eax = lo(eaxIn(R), 0);
    m.w32(u32(E - 4), t);
    m.w8(u32(E - 9), 0);
    m.w8(u32(E - 8), 0);
    if (m.i8(u32(t + 0x60)) <= 0) { h('5ec0:none'); return lo16(eax, 0); }        // untested
    saveReg(R, u32(E - 0x14), 'ebx');
    saveReg(R, u32(E - 0x18), 'ebp');
    saveReg(R, u32(E - 0x1c), 'esi');
    let ebx = r0.ebx, esi = r0.esi, edi = t;
    const rg = () => ({ ebx, ebp: fn, esi, edi, eax });
    do {
      eax = u32(V(R, E - 0x24, rg(), u32(t + 0x58), 0x24, m.u32(u32(E - 8))));
      const n = m.u16(u32(eax + 0x64));
      if (ebx !== undefined && ebx !== null) ebx = lo16(ebx, n);
      esi = 0;
      if (i16(n) > 0) {
        edi = u32(eax + 0x5c);
        do {
          eax = u32(V(R, E - 0x24, rg(), edi, 0x24, esi));
          let ok = true;
          if (fn !== 0) {
            eax = u32(C(R, E - 0x2c, rg(), fn, null, eax, m.u32(u32(E - 4)), 1));
            ok = (eax & 0xff) !== 0;
          } else h('5ec0:all');                                   // untested
          if (ok) m.w8(u32(E - 9), m.u8(u32(E - 9)) + 1);
          esi = u32(esi + 1);
        } while (i16(esi) < i16(n));
        edi = m.u32(u32(E - 4));
      }
      const k = (m.u8(u32(E - 8)) + 1) & 0xff;
      eax = lo(eax, k);
      m.w8(u32(E - 8), k);
    } while (m.i8(u32(E - 8)) < m.i8(u32(t + 0x60)));
    return lo16(eax, m.i8(u32(E - 9)));
  });

  // 008075f0, 00807710 (thiscall; a competition, a person; ret 8): the
  // league's rule (list +0x1c, count +0x24) of byte +0 2 and byte +8 1 / 2
  // for the competition, else one for none, whose byte +9 is 0, 1 (the
  // person's team, vf 0x90, is of the competition's nation +0x4c, or has
  // none) or 2 (is of another); 0 without one or when its byte +0xa is below 0. ecx at E-4 (its
  // top byte the 1 / 2), ebx .. edi saved at E-8 .. E-0x14; the index is
  // the low byte of the person's slot.
  const ruleFor = kind => (R, t, comp, person) => {
    const m = R.m, E = R.sp;
    t = u32(t); comp = u32(comp); person = u32(person);
    const r0 = R.regs || {};
    m.w32(u32(E - 4), t);
    saveReg(R, u32(E - 8), 'ebx');
    saveReg(R, u32(E - 0xc), 'ebp');
    saveReg(R, u32(E - 0x10), 'esi');
    saveReg(R, u32(E - 0x14), 'edi');
    let edi = r0.edi, esi = person;
    const rg = () => ({ ebx: r0.ebx, ebp: t, esi, edi });
    let who = 0;
    if (person !== 0 && comp !== 0) {
      edi = comp;
      who = 1;
      const team = () => u32(V(R, E - 0x18, rg(), person, 0x90));
      const nation = () => u32(C(R, E - 0x18, rg(), 0x0074d2f0, team()));
      if (team() !== 0 && nation() !== 0) {
        edi = m.u32(u32(comp + 0x4c));
        if (edi !== 0 && edi !== nation()) who = 2;
      }
    } else h('75f0:none');                                        // untested
    m.w8(u32(E - 1), who);
    const l = u32(t + 0x1c);
    edi = comp; esi = l;
    const lrg = i => ({ ebx: lo(r0.ebx || 0, i), ebp: t, esi: l, edi: comp });
    for (const c of [comp, 0]) {
      for (const e of entries(R, E - 0x1c, lrg, l, u32(E + 8))) {
        const w = m.u8(u32(e + 9));
        if (m.u8(e) === 2 && m.u32(u32(e + 4)) === c && (w === 0 || w === who) && m.u8(u32(e + 8)) === kind) {
          h(`75f0:${kind}-${c === 0 ? 'any' : 'own'}-${w === 0 ? 0 : 1}`);
          if (m.i8(u32(e + 0xa)) < 0) { h('75f0:negative'); return 0; }
          return e;
        }
      }
    }
    return 0;
  };
  def(0x008075f0, 2, 'u32', ruleFor(1));
  def(0x00807710, 2, 'u32', ruleFor(2));

  // 00807830 (thiscall; two teams; ret 8): when both are of one competition
  // (+0x30), the league's rule of byte +0 1 and byte +8 1 for it or for
  // none (+4); else 0. ebp, edi, ebx, esi saved at E-4 .. E-0x10; the index
  // is the low byte of the first argument's slot.
  def(0x00807830, 2, 'u32', (R, t, a, b) => {
    const m = R.m, E = R.sp;
    t = u32(t); a = u32(a); b = u32(b);
    const r0 = R.regs || {};
    saveReg(R, u32(E - 4), 'ebp');
    saveReg(R, u32(E - 8), 'edi');
    if (a === 0 || b === 0) { h('7830:none'); return 0; }         // untested
    const c = m.u32(u32(a + 0x30));
    if (c === 0 || c !== m.u32(u32(b + 0x30))) { h('7830:other'); return 0; }
    saveReg(R, u32(E - 0xc), 'ebx');
    saveReg(R, u32(E - 0x10), 'esi');
    const l = u32(t + 0x1c);
    const rg = i => ({ ebx: lo(r0.ebx || 0, i), ebp: a, esi: l, edi: t });
    for (const e of entries(R, E - 0x18, rg, l, u32(E + 4))) {
      if (m.u8(e) !== 1) continue;
      const x = m.u32(u32(e + 4));
      if ((x === 0 || x === m.u32(u32(a + 0x30))) && m.u8(u32(e + 8)) === 1) { h('7830:found-' + (x === 0 ? 0 : 1)); return e; } // untested
    }
    return 0;
  });

  // 00807060 (thiscall on the league's rules; team, person, date; ret 0xc):
  // al 1 when the person may move on the date: without a team (00723c90)
  // yes; else one of the windows (list +4, count +0xc) is theirs (00806460)
  // and open on the day of the season (008066e0), or there is none but of
  // kind 5 (byte +0xc). The count of the others at E-5, the index at E-4;
  // edi, ebp, esi, ebx saved at E-0xc .. E-0x18.
  def(0x00807060, 3, 'u32', (R, t, team, person, date) => {
    const m = R.m, E = R.sp;
    t = u32(t); team = u32(team); person = u32(person); date = u32(date);
    const r0 = R.regs || {};
    saveReg(R, u32(E - 0xc), 'edi');
    let ebp = r0.ebp, esi = r0.esi, eax = eaxIn(R);
    const rg = () => ({ ebx: u32(t + 4), ebp, esi, edi: t, eax });
    m.w8(u32(E - 5), 0);
    if (person !== 0) {
      eax = u32(C(R, E - 0x10, { edi: t }, 0x00723c90, person));
      if (eax === 0) { h('7060:no-team'); return 1; }             // untested
    } else h('7060:no-person');                                   // untested
    saveReg(R, u32(E - 0x10), 'ebp');
    saveReg(R, u32(E - 0x14), 'esi');
    esi = date;
    C(R, E - 0x1c, { esi, edi: t }, 0x00806120, null, m.u16(u32(date + 6)));
    let d = u32(C(R, E - 0x1c, { esi, edi: t }, 0x00975ee0, date, 0x00d55744));
    if (i16(d) > 0x16c) {
      h('7060:next');                                             // untested
      const q = Math.trunc(((d - 0x16d) & 0xffff) / 0x16c);
      d = u32(d + 0xfffffe94 - Math.imul(q, 0x16c));
    }
    ebp = d;
    eax = d;
    saveReg(R, u32(E - 0x18), 'ebx');
    m.w8(u32(E - 4), 0);
    if (m.i8(u32(t + 0xc)) <= 0) { h('7060:none'); return lo(eax, 1); }   // untested
    do {
      const e = esi = eax = u32(V(R, E - 0x20, rg(), u32(t + 4), 0x24, m.u32(u32(E - 4))));
      if (m.u8(u32(e + 0xc)) !== 5) m.w8(u32(E - 5), m.u8(u32(E - 5)) + 1);
      eax = u32(C(R, E - 0x28, rg(), 0x00806460, t, e, team, person));
      if ((eax & 0xff) !== 0) {
        eax = u32(C(R, E - 0x2c, rg(), 0x008066e0, t, d, date, e, u32(e + 6)));
        if ((eax & 0xff) !== 0) { h('7060:open'); return lo(eax, 1); }
      }
      m.w8(u32(E - 4), m.u8(u32(E - 4)) + 1);
    } while (m.i8(u32(E - 4)) < m.i8(u32(t + 0xc)));
    if (m.u8(u32(E - 5)) === 0) { h('7060:only-5'); return lo(eax, 1); }  // untested
    h('7060:closed');                                             // untested
    return lo(eax, 0);
  });

  // 008086b0 (thiscall on the league's rules; person, team; ret 8): al =
  // 0x50 when the league lets the team sign the person, 0xff when not: the
  // signings made so far (00755f60: 0, 0, the rule's byte +9) and the
  // people the rule counts (00755ec0) below the rules' byte +0xa, no rule
  // against the person's own team, 008081e0 and 00807590 no objection.
  // 00723c90 of the person at E-4; ebx .. edi saved at E-8 .. E-0x14; the
  // counting function in the person's slot.
  def(0x008086b0, 2, 'u32', (R, t, person, team) => {
    const m = R.m, E = R.sp;
    t = u32(t); person = u32(person); team = u32(team);
    const r0 = R.regs || {};
    m.w32(u32(E - 4), t);
    saveReg(R, u32(E - 8), 'ebx');
    saveReg(R, u32(E - 0xc), 'ebp');
    saveReg(R, u32(E - 0x10), 'esi');
    saveReg(R, u32(E - 0x14), 'edi');
    const S = u32(E - 0x14);
    let ebx = r0.ebx, esi = r0.esi, eax = 0;
    const rg = () => ({ ebx, ebp: t, esi, edi: person, eax });
    eax = u32(C(R, S - 4, rg(), 0x00723c90, person));
    const own = eax;
    esi = team;
    m.w32(u32(E - 4), own);
    const no = l => { h('86b0:' + l); return lo(eax, 0xff); };
    ebx = eax = u32(C(R, S - 0xc, rg(), 0x008075f0, t, m.u32(u32(team + 0x30)), person));
    if (ebx !== 0) {
      const k = m.i8(u32(ebx + 9));
      m.w32(u32(S - 4), k);
      m.w32(u32(S - 8), 0);
      m.w32(u32(S - 0xc), 0);
      eax = u32(C(R, S - 0x10, rg(), 0x0074d2e0, team));
      eax = u32(C(R, S - 0x10, rg(), 0x00755f60, eax, 0, 0, k));
      if (eax !== 0) { h('86b0:count'); eax = u32(m.i8(u32(eax + 4))); }  // untested
      if ((eax | 0) >= m.i8(u32(ebx + 0xa))) return no('first');  // untested
    }
    ebx = eax = u32(C(R, S - 0xc, rg(), 0x00807710, t, m.u32(u32(team + 0x30)), person));
    if (ebx !== 0) {
      const k = m.u8(u32(ebx + 9));
      if (k !== 0) h('86b0:fn-' + (k === 1 ? 1 : 2));             // untested: 2
      const fn = k === 0 ? 0x007295b0 : k === 1 ? 0x00729600 : 0x00729660;
      m.w32(u32(E + 4), fn);
      m.w32(u32(S - 4), 0);
      const club = eax = u32(C(R, S - 8, rg(), 0x0074d2e0, team));
      m.w32(u32(S - 8), club);
      eax = u32(C(R, S - 0xc, rg(), 0x007220f0, person));
      eax = u32(C(R, S - 0x10, rg(), fn, null, eax, club, 0));
      if ((eax & 0xff) !== 0) {
        m.w32(u32(S - 4), fn);
        eax = u32(C(R, S - 8, rg(), 0x0074d2e0, team));
        eax = u32(C(R, S - 8, rg(), 0x00755ec0, eax, fn));
        if (i16(eax) >= m.i8(u32(ebx + 0xa))) return no('second'); // untested
      }
    }
    eax = u32(C(R, S - 0xc, rg(), 0x00807830, t, team, own));
    if (eax !== 0) return no('own');                              // untested
    eax = u32(C(R, S - 0x18, rg(), 0x008081e0, t, 0, team, 0, 0, person));
    if ((eax & 0xff) !== 0) return no('81e0');
    eax = permit(R, u32(S - 8), rg(), t, person);
    if ((eax & 0xff) !== 0) return no('7590');
    return lo(eax, 0x50);
  });

  // 00809700 (thiscall on the league's rules; person, team, a kind byte
  // (not read), the wage; ret 0x10): al = 0x50 when one more signing is
  // allowed, 0x3c when the permit needed (00807590) will be given by the
  // rule of kind 3 (00809400), 0xff when not. SEH; a date record at E-0x24
  // (the rule's three dwords at E-0x18); ebx .. edi saved at E-0x28 ..
  // E-0x34.
  def(0x00809700, 4, 'u32', (R, t, person, team, how, wage) => {
    const m = R.m, E = R.sp;
    t = u32(t); person = u32(person); team = u32(team);
    const r0 = R.regs || {};
    const done = seh(R, E, 0x00a7dcd8);
    try {
      saveReg(R, u32(E - 0x28), 'ebx');
      saveReg(R, u32(E - 0x2c), 'ebp');
      saveReg(R, u32(E - 0x30), 'esi');
      saveReg(R, u32(E - 0x34), 'edi');
      const S = u32(E - 0x34);
      let ebx = r0.ebx, ebp = r0.ebp, eax = 0;
      const rg = () => ({ ebx, ebp, esi: team, edi: t, eax });
      const D = u32(E - 0x24);
      m.w16(u32(D + 6), 0x76c);
      m.w16(u32(D + 4), 0);
      m.w32(D, 0x00add61c);
      m.w8(u32(D + 8), 0);
      m.w32(u32(E - 4), 0);
      const no = l => { h('9700:' + l); return lo(eax, 0xff); };
      eax = m.u32(u32(team + 0x30));
      const a = ebp = u32(C(R, S - 8, rg(), 0x00807910, t, eax));
      eax = m.u32(u32(team + 0x30));
      const b = ebx = eax = u32(C(R, S - 8, rg(), 0x008079d0, t, eax));
      const club = sp => u32(C(R, sp, rg(), 0x0074d2e0, team));
      if (a !== 0) {                                              // untested
        eax = club(S - 4);
        if (eax !== 0) {
          m.w32(u32(S - 4), 0xffffffff);
          m.w32(u32(S - 8), 0);
          m.w32(u32(S - 0xc), 1);
          eax = club(S - 0x10);
          eax = u32(C(R, S - 0x10, rg(), 0x00755f60, eax, 1, 0, 0xffffffff));
          eax = u32((eax !== 0 ? m.i8(u32(eax + 4)) : 0) + 1);
          if ((eax | 0) > m.i8(u32(a + 5))) return no('first');   // untested
          h('9700:first-ok');                                     // untested
        }
      }
      if (b !== 0) {                                              // untested
        eax = club(S - 4);
        if (eax !== 0) {
          m.w32(u32(S - 4), 0x00729700);
          eax = club(S - 8);
          eax = u32(C(R, S - 8, rg(), 0x00755de0, eax, 0x00729700));
          const lim = m.i8(u32(b + 5));
          const n = i16(eax) + 1;
          eax = u32(lim);
          if (n > lim) return no('second');                       // untested
          h('9700:second-ok');                                    // untested
        }
      }
      ebp = person;
      eax = u32(C(R, S - 0x18, rg(), 0x00808080, t, 0, team, 0, 0, person));
      if ((eax & 0xff) !== 0) return no('8080');
      eax = u32(C(R, S - 0x18, rg(), 0x008081e0, t, 0, team, 0, 0, person));
      if ((eax & 0xff) !== 0) return no('81e0');
      eax = permit(R, u32(S - 8), rg(), t, person);
      if ((eax & 0xff) === 0) return lo(eax, 0x50);
      // untested from here: a permit
      eax = u32(C(R, S - 0xc, rg(), 0x00809400, t, D, 3));
      const need = m.i32(u32(E - 0x14));
      const yes = l => { h('9700:' + l); return lo(eax, 0x3c); };
      eax = lo(eax, m.u8(u32(E - 0x16)));
      if ((eax & 0xff) === 0) {
        eax = u32(C(R, S - 4, rg(), 0x00722050, person));
        if (eax === 0) return no('no-player');                    // untested
        eax = u32(C(R, S - 4, rg(), 0x0076bed0, eax));
        return i8(eax) < need ? no('share') : yes('share-ok');    // untested: share
      }
      const k = m.u8(u32(E - 0x17));
      eax = lo(eax, k);
      if (k === 1) {
        eax = u32(wage);
        return (eax | 0) <= need ? no('wage') : yes('wage-ok');   // untested
      }
      if (k !== 2) return no('kind');                             // untested
      eax = u32(C(R, S - 4, rg(), 0x007220f0, person));
      if (eax === 0) return no('no-actual');                      // untested
      eax = u32(C(R, S - 4, rg(), 0x007220f0, person));
      eax = u32(V(R, S - 4, rg(), eax, 8));
      eax = u32(i16(eax));
      return (eax | 0) > need ? yes('rep-ok') : no('rep');        // untested
    } finally { done(); }
  });

  // ---- 006caf50 --------------------------------------------------------------
  // (cdecl; team or 0, person, kind byte, flag byte): al 1 when the person
  // may be approached for the team: a person with vf 0x138 and not 0x140;
  // with the flag, no open offer of the team (006c7fe0); then by the
  // contract, the person's club, vf 0x90 / 0x84 and the kind (006cd820 asks
  // kind 1; 3 .. 7 are other callers'). SEH; the contract at E-0x1c, the
  // player at E-0x18, a date at E-0x14; the injured flag (vf 0x50(0, 0)) in
  // the person's slot (low byte); ebx, ebp, esi, edi saved at E-0x20 ..
  // E-0x2c.
  def(0x006caf50, 4, 'u32', (R, _, team, person, kind, flag) => {
    const m = R.m, E = R.sp;
    team = u32(team); person = u32(person); kind &= 0xff;
    const r0 = R.regs || {};
    const done = seh(R, E, 0x00a6d8a8);
    try {
      saveReg(R, u32(E - 0x20), 'ebx');
      saveReg(R, u32(E - 0x24), 'ebp');
      saveReg(R, u32(E - 0x28), 'esi');
      let ebx = r0.ebx, ebp = r0.ebp, edi = r0.edi, eax = 0;
      const esi = person;
      const rg = () => ({ ebx, ebp, esi, edi, eax });
      const no = l => { h('af50:' + l); return lo(eax, 0); };
      const al = () => (eax & 0xff) !== 0;
      const pv = (sp, slot, ...a) => (eax = u32(V(R, sp, rg(), person, slot, ...a)));
      const S3 = u32(E - 0x28), S = u32(E - 0x2c);
      m.w32(u32(E - 0x18), 0);
      const con = ebp = pv(S3 - 4, 0xdc);
      m.w32(u32(E - 0x1c), con);
      const player = ebx = eax = u32(C(R, S3 - 4, rg(), 0x007220f0, person));
      m.w32(u32(E - 0x18), player);
      eax = u32(C(R, S3 - 4, rg(), 0x00722030, person));
      if (eax === 0) return no('no-722030');                      // untested
      pv(S3 - 4, 0x140);
      if (al()) return no('140');                                 // untested
      pv(S3 - 4, 0x138);
      if (!al()) return no('138');                                // untested
      eax = lo(eax, flag);
      saveReg(R, S, 'edi');
      edi = team;
      if (al()) {
        m.w32(u32(S - 4), team);
        m.w32(u32(S - 8), person);
        eax = u32(C(R, S - 0x10, rg(), 0x009824d0, null, m.u8(REG_DEALS)));
        eax = u32(C(R, S - 0xc, rg(), 0x006c7fe0, eax, person, team));
        if (al()) return no('offer');                             // untested
      } else h('af50:no-flag');
      let hurt = 0;
      if (player !== 0) {
        eax = u32(V(R, S - 0xc, rg(), player, 0x50, 0, 0));
        hurt = al() ? 1 : 0;
      } else h('af50:no-player');                                 // untested
      m.w8(u32(E + 8), hurt);
      if (con !== 0) {
        eax = u32(C(R, S - 8, rg(), 0x00547b90, con, u32(E - 0x14)));
        if (m.u16(u32(eax + 6)) === 0x76c && kind === 3) return no('empty-date');   // untested
      }
      if (team !== 0 && m.u8(u32(team + 0x24)) !== 0) {
        eax = lo(eax, m.u8(u32(team + 0x24)));
        if ((eax & 0xff) === 1) return no('team-1');              // untested
        h('af50:team-kind');                                      // untested
        return lo(eax, 1);
      }
      ebp = eax = u32(C(R, S - 4, rg(), 0x00722d10, person));
      const club = ebp;
      if (kind !== 4 && club === 0) return no('no-club');
      if (team !== 0) {
        eax = u32(C(R, S - 4, rg(), 0x0074d2e0, team));
        ebx = eax = u32(V(R, S - 4, rg(), eax, 0x34));
      } else { ebx = 0; h('af50:no-team'); }                      // untested
      const mgr = ebx;
      pv(S - 4, 0x90);
      let job = 0;                                                // the slot giving the person's kind
      if (eax !== 0) {
        job = 0x9c;
        if (team !== 0) {
          if (club === m.u32(u32(team + 0x1c))) {
            h('af50:own-club');
            eax = lo(eax, hurt);
            if (hurt === 0) return no('own-club-0');
            eax = lo(eax, kind);
            if (kind !== 1 && kind !== 2) return no('own-club-kind'); // untested
          }
          eax = con;
          if (con !== 0) {
            eax = u32(V(R, S - 4, rg(), con, 0x1c));
            if ((eax & 0xff) === 5) {
              h('af50:loan');                                     // untested
              edi = m.u32(u32(team + 0x1c));
              eax = u32(C(R, S - 4, rg(), 0x00781d60, con));
              if (eax === edi) return no('loan-club');            // untested
              edi = team;
            }
          }
        }
      } else {
        pv(S - 4, 0x84);
        if (eax !== 0) job = 0x88;
        h('af50:84-' + job);
      }
      if (job !== 0) {
        pv(S - 4, job);
        eax = u32(C(R, S - 8, rg(), 0x00722550, null, eax));
        if (al()) return no('chairman-' + job.toString(16));
        m.w32(u32(S - 4), 0);
        pv(S - 8, job);
        eax = u32(C(R, S - 0xc, rg(), 0x00722560, null, eax, 0));
        if (al()) return no('kind-' + job.toString(16));
      }
      // 006cb177: a loan with another club's option
      eax = player;
      if (player !== 0) {
        eax = u32(V(R, S - 4, rg(), player, 0x68));
        if (al()) {
          h('af50:68');                                           // untested
          for (const [o, v] of [[4, 0], [8, 0x00d1d740], [0xc, 0x00d15d18], [0x10, 0]]) m.w32(u32(S - o), v);
          pv(S - 0x14, 0xe0);
          eax = u32(C(R, S - 0x18, rg(), 0x00a40114, null, eax, 0, 0x00d15d18, 0x00d1d740, 0));
          if (eax !== 0 && m.i32(u32(eax + 0x38)) > -1 && team !== 0 && m.u32(u32(team + 0x1c)) !== m.u32(u32(eax + 8))) return no('68-other'); // untested
        }
      }
      // 006cb1c5: the team's manager's object against the person's club's
      let same = true;
      if (mgr !== 0) {
        eax = m.u32(u32(mgr + 0x50));
        if (eax !== 0) {
          h('af50:manager');                                      // untested
          same = false;
          if (club !== 0) {
            eax = u32(V(R, S - 4, rg(), club, 0x18));
            if (al()) {
              eax = u32(V(R, S - 4, rg(), club, 0x34));
              if (eax !== 0) {
                eax = u32(V(R, S - 4, rg(), club, 0x34));
                eax = m.u32(u32(eax + 0x50));
                same = eax === m.u32(u32(mgr + 0x50));
              }
            }
          }
        }
      }
      if (ebx !== undefined && ebx !== null) ebx = lo(ebx, kind);
      if (!same && kind === 5) return no('manager-5');            // untested
      if (kind === 4 || kind === 3) {                             // untested
        eax = player;
        if (player === 0) return no('34-player');                 // untested
        eax = u32(V(R, S - 4, rg(), player, 0x68));
        if (al()) return no('34-68');                             // untested
        eax = u32(V(R, S - 4, rg(), player, 0x6c));
        if (al()) return no('34-6c');                             // untested
        pv(S - 4, 0x9c);
        eax = u32(C(R, S - 8, rg(), 0x00722520, null, eax));
        if (!al()) return no('34-kind');                          // untested
        eax = con;
        if (con !== 0) {
          eax = u32(V(R, S - 4, rg(), con, 0x58));
          if (al()) return no('34-58');                           // untested
        }
      }
      if (kind === 5) {                                           // untested
        if (club !== 0) {
          eax = u32(V(R, S - 4, rg(), club, 0x18));
          if (al()) {
            eax = u32(C(R, S - 0xc, rg(), 0x007563f0, club, person, team));
            if (eax !== 0) return no('5-entry');                  // untested
          }
        }
        eax = lo(eax, hurt);
        return hurt === 0 ? lo(eax, 1) : no('5');                 // untested
      }
      if (kind === 1 || kind === 2 || kind === 7) {
        eax = lo(eax, hurt);
        if (hurt !== 0) {
          eax = u32(C(R, S - 0xc, rg(), 0x006c5250, null, team, person));
          if (!al()) return no('5250');                           // untested
        }
      }
      if (kind !== 6) return lo(eax, 1);
      // kind 6 (006cb2ff): a move at the contract's end between two clubs of
      // the nation 0x308's leagues
      const teamOf = () => pv(S - 4, 0x90);
      const nationOf = x => (eax = u32(C(R, S - 4, rg(), 0x0074d2f0, x)));
      const is308 = x => { eax = u32(C(R, S - 4, rg(), 0x0075ba00, x)); return al(); };
      if (team === 0) return no('6-team');                        // untested
      if (nationOf(team) === 0) return no('6-nation');            // untested
      if (!is308(nationOf(team))) return no('6-308');
      if (teamOf() === 0) return no('6-90');                      // untested
      if (nationOf(teamOf()) === 0) return no('6-90-nation');     // untested
      if (!is308(nationOf(teamOf()))) return no('6-90-308');
      eax = u32(V(R, S - 4, rg(), con, 0x58));
      if (al()) return no('6-58');
      edi = m.u32(u32(teamOf() + 0x1c));
      eax = u32(C(R, S - 4, rg(), 0x00722d10, person));
      if (edi !== eax) return no('6-loan');                       // untested
      edi = team;
      m.w32(u32(S - 4), team);
      eax = u32(C(R, S - 8, rg(), 0x006c2d60, null));
      eax = u32(C(R, S - 8, rg(), 0x006c02f0, eax, team));
      if (eax !== 0) {
        eax = u32(C(R, S - 0x10, rg(), 0x00807060, eax, team, person, DATE));
        if (!al()) return no('6-window');                         // untested
      }
      const D = u32(E - 0x14);
      const crg = () => Object.assign(rg(), { esi: con });
      eax = u32(C(R, S - 8, crg(), 0x00547b90, con, D));
      const y = m.u16(u32(eax + 6));
      eax = lo16(eax, y);
      if (!(y > m.u16(TODAY + 2))) return no('6-year');           // untested
      eax = u32(C(R, S - 8, crg(), 0x00547b90, con, D));
      m.w32(u32(S - 4), DATE);
      m.w32(u32(E - 4), 0);
      eax = u32(C(R, S - 8, crg(), 0x00975ee0, eax, DATE));
      eax = u32(div(eax, 0x16d));
      if (i8(eax) <= 1) return no('6-years');
      h('af50:6');
      return lo(eax, 1);
    } finally { done(); }
  });

  // ---- 006c6d40 --------------------------------------------------------------
  // (thiscall; person, team, byte *how, date *when, dword *price; ret 0x14):
  // al 1 when the person can come at the end of the contract: it ends
  // within 183 days, the person is a player of another club, not injured
  // long (vf 0x50), in a nation that allows it (006c2aa0). *how = 1, *when
  // = the end, *price = 0067ff50 when a fee is due (006c3ec0). SEH; this at
  // E-0x18, a date at E-0x14; ebx, ebp, esi, edi saved at E-0x1c .. E-0x28.
  def(0x006c6d40, 5, 'u32', (R, t, person, team, how, when, price) => {
    const m = R.m, E = R.sp;
    t = u32(t); person = u32(person); team = u32(team);
    how = u32(how); when = u32(when); price = u32(price);
    const r0 = R.regs || {};
    const done = seh(R, E, 0x00a6d8a8);
    try {
      saveReg(R, u32(E - 0x1c), 'ebx');
      m.w32(u32(E - 0x18), t);
      let ebp = r0.ebp, esi = r0.esi, edi = r0.edi, eax = eaxIn(R);
      const rg = () => ({ ebx: person, ebp, esi, edi, eax });
      const no = l => { h('6d40:' + l); return lo(eax, 0); };
      const al = () => (eax & 0xff) !== 0;
      if (person === 0) return no('no-person');                   // untested
      eax = u32(C(R, E - 0x20, rg(), 0x00722030, person));
      if (eax === 0) return no('no-722030');                      // untested
      if (price !== 0) m.w32(price, 0);
      eax = how;
      if (how !== 0) m.w8(how, 0);
      saveReg(R, u32(E - 0x20), 'ebp');
      ebp = team;
      if (team === 0) return no('no-team');                       // untested
      saveReg(R, u32(E - 0x24), 'esi');
      const S = u32(E - 0x24);
      const con = esi = eax = u32(V(R, S - 4, rg(), person, 0xdc));
      if (con === 0) return no('no-contract');
      if (m.u16(u32(con + 0x22)) === 0x76c && m.u16(u32(con + 0x20)) === 1) return no('empty');
      eax = m.u32(u32(con + 8));
      if (eax === m.u32(u32(team + 0x1c))) return no('own-club'); // untested
      eax = u32(C(R, S - 4, rg(), 0x007220f0, person));
      if (eax !== 0) {
        eax = u32(C(R, S - 4, rg(), 0x007220f0, person));
        eax = u32(V(R, S - 0xc, rg(), eax, 0x50, 0, 0));
        if (al()) return no('50');
      }
      eax = m.u32(u32(con + 8));
      if (eax !== 0) {
        eax = u32(V(R, S - 4, rg(), con, 0x1c));
        if (!al()) {
          eax = u32(V(R, S - 4, rg(), m.u32(u32(con + 8)), 0x18));
          if (al()) {
            eax = m.u32(u32(con + 8));
            const n = m.u32(u32(eax + 0x9c));
            if (n !== 0) {
              eax = u32(C(R, S - 4, rg(), 0x006c2aa0, n));
              if (!al()) return no('nation');                     // untested
            }
          }
        }
      }
      eax = u32(V(R, S - 4, rg(), person, 0x9c));
      eax = u32(C(R, S - 8, rg(), 0x00722520, null, eax));
      if (!al()) return no('no-player');                          // untested
      eax = u32(C(R, S - 4, rg(), 0x0074d2e0, team));
      if (eax !== 0) {
        eax = u32(C(R, S - 4, rg(), 0x0074d2e0, team));
        eax = u32(V(R, S - 4, rg(), eax, 0x34));
      }
      const D = u32(E - 0x14);
      const end = eax = u32(C(R, S - 8, rg(), 0x00547b90, con, D));
      m.w32(u32(S - 4), end);
      m.w32(u32(E - 4), 0);
      eax = u32(C(R, S - 0xc, rg(), 0x009761a0, DATE, 0xb7));
      eax = dateCmp(R, S - 8, rg(), 0x00420d80, eax, end);
      m.w32(u32(E - 4), 0xffffffff);
      if (!al()) return no('not-ending');
      saveReg(R, u32(E - 0x28), 'edi');
      const S2 = u32(E - 0x28);
      edi = when;
      if (when !== 0) {
        eax = u32(C(R, S2 - 8, rg(), 0x00547b90, con, D));
        m.w16(u32(when + 6), m.u16(u32(eax + 6)));
        m.w16(u32(when + 4), m.u16(u32(eax + 4)));
        m.w32(D, DATE_VT);
      }
      edi = price;
      if (price !== 0) {
        m.w32(price, 0);
        eax = u32(C(R, S2 - 0x10, rg(), 0x006c3ec0, t, person, con, team));
        if (al()) {
          h('6d40:fee');
          eax = u32(C(R, S2 - 4, rg(), 0x00723c90, person));
          if (eax !== 0) {
            m.w32(u32(S2 - 4), 0);
            eax = u32(C(R, S2 - 8, rg(), 0x00723c90, person));
            const c = eax = u32(C(R, S2 - 8, rg(), 0x0074d2e0, eax));
            m.w32(u32(S2 - 8), c);
            eax = u32(C(R, S2 - 0xc, rg(), 0x00722050, person));
            eax = u32(C(R, S2 - 0xc, rg(), 0x0067ff50, eax, c, 0));
            m.w32(price, eax);
          }
        }
      }
      eax = how;
      if (how !== 0) m.w8(how, 1);
      h('6d40:yes');
      return lo(eax, 1);
    } finally { done(); }
  });

  // ---- 006c0820 --------------------------------------------------------------
  // (thiscall; person, team, byte *how, dword *price, date *when; ret 0x14):
  // al 1 when the person can come now. Out of contract (or an empty end):
  // *how = 3, *price = 0067ff50; not a player: *how = 3, *price = the wage
  // left (00764e80) between 1000 and 1000000; a player of another club
  // whose contract allows it (vf 0x5c): *how = 2, *price = half of that and
  // 005d8670 (not ported). *when: today, or the league's date (00806b70).
  // The registry's value object at E-0xc, this at E-8 (a date later); esi,
  // edi, ebp, ebx saved at E-0x10 .. E-0x1c; the league's rules in the
  // person's slot.
  def(0x006c0820, 5, 'u32', (R, t, person, team, how, price, when) => {
    const m = R.m, E = R.sp;
    t = u32(t); person = u32(person); team = u32(team);
    how = u32(how); price = u32(price); when = u32(when);
    const r0 = R.regs || {};
    saveReg(R, u32(E - 0x10), 'esi');
    m.w32(u32(E - 8), t);
    m.w32(u32(E - 0xc), 0);
    let ebx = r0.ebx, ebp = r0.ebp, edi = r0.edi, eax = eaxIn(R);
    const rg = () => ({ ebx, ebp, esi: person, edi, eax });
    const no = l => { h('0820:' + l); return lo(eax, 0); };
    const al = () => (eax & 0xff) !== 0;
    if (person === 0) return no('no-person');                     // untested
    const T = u32(E - 0x10);
    const people = () => (eax = u32(C(R, T - 4, rg(), 0x00722030, person)));
    if (people() === 0) return no('no-722030');                   // untested
    eax = u32(V(R, T - 4, rg(), vb(m, people()), 0x98));
    if (eax !== 0) {
      eax = u32(V(R, T - 4, rg(), vb(m, people()), 0x98));
      eax = u32(V(R, T - 4, rg(), eax, 8));
    }
    saveReg(R, u32(E - 0x14), 'edi');
    edi = price;
    if (price !== 0) {
      eax = u32(C(R, E - 0x1c, rg(), 0x009824d0, null, m.u8(REG_VALUES)));
      m.w32(u32(E - 0xc), eax);
      m.w32(price, 0);
    }
    if (when !== 0) {
      h('0820:when');                                             // untested
      m.w16(u32(when + 6), m.u16(TODAY + 2));
      m.w16(u32(when + 4), m.u16(TODAY));
    }
    eax = how;
    if (how !== 0) m.w8(how, 0);
    saveReg(R, u32(E - 0x18), 'ebp');
    ebp = team;
    if (team === 0) return no('no-team');                         // untested
    saveReg(R, u32(E - 0x1c), 'ebx');
    const S = u32(E - 0x1c);
    eax = u32(V(R, S - 4, rg(), person, 0xdc));
    const con = ebx = eax;
    eax = u32(C(R, S - 8, rg(), 0x006c02f0, t, team));
    const rules = eax;
    m.w32(u32(E + 4), rules);
    eax = u32(C(R, S - 4, rg(), 0x007220f0, person));
    if (eax !== 0) {
      eax = u32(C(R, S - 4, rg(), 0x007220f0, person));
      eax = u32(V(R, S - 0xc, rg(), eax, 0x50, 0, 0));
      if (al()) return no('50');
    }
    const yes = l => { h('0820:' + l); return lo(eax, 1); };
    const setHow = k => { eax = how; if (how !== 0) m.w8(how, k); };
    let free = con === 0;
    if (!free) {
      eax = u32(C(R, S - 4, rg(), 0x005237f0, con));
      free = al();
      if (free) h('0820:empty');
    }
    if (free) {
      // 006c0a43
      setHow(3);
      if (price !== 0) {
        eax = u32(C(R, S - 4, rg(), 0x00722050, person));
        let ok = eax !== 0;
        if (ok) { eax = u32(C(R, S - 4, rg(), 0x00723c90, person)); ok = eax !== 0; }
        if (ok) {
          eax = u32(C(R, S - 4, rg(), 0x00723c90, person));
          eax = u32(C(R, S - 4, rg(), 0x0074d2e0, eax));
          ok = eax !== 0;
        }
        if (ok) {
          m.w32(u32(S - 4), 1);
          eax = u32(C(R, S - 8, rg(), 0x00723c90, person));
          const c = eax = u32(C(R, S - 8, rg(), 0x0074d2e0, eax));
          m.w32(u32(S - 8), c);
          eax = u32(C(R, S - 0xc, rg(), 0x00722050, person));
          eax = u32(C(R, S - 0xc, rg(), 0x0067ff50, eax, c, 1));
          m.w32(price, eax);
          h('0820:free-fee');
        } else { m.w32(price, 0); h('0820:free'); }
      }
      if (rules !== 0 && when !== 0) {                            // untested
        eax = u32(C(R, S - 0x20, rg(), 0x00806b70, rules, u32(E - 8), team, person, 0, 0, 0, 0));
        m.w16(u32(when + 6), m.u16(u32(eax + 6)));
        m.w16(u32(when + 4), m.u16(u32(eax + 4)));
        return yes('free-when');                                  // untested
      }
      return yes('free-yes');
    }
    eax = m.u32(u32(con + 8));
    if (eax === m.u32(u32(team + 0x1c))) return no('own-club');   // untested
    eax = u32(V(R, S - 4, rg(), person, 0x9c));
    eax = u32(C(R, S - 8, rg(), 0x00722520, null, eax));
    if (!al()) {                                                  // untested
      if (price !== 0) {
        eax = u32(C(R, S - 4, rg(), 0x00764e80, con));
        m.w32(price, (eax | 0) < 0x3e8 ? 0x3e8 : (eax | 0) > 0xf4240 ? 0xf4240 : eax);
      }
      setHow(3);
      return yes('staff');                                        // untested
    }
    const club = sp => (eax = u32(C(R, sp, rg(), 0x0074d2e0, team)));
    if (club(S - 4) !== 0) {
      club(S - 4);
      eax = u32(V(R, S - 4, rg(), eax, 0x34));
      if (eax !== 0 && (m.u8(u32(eax + 0x62)) & 1) !== 0) return no('human');       // untested
    }
    eax = u32(V(R, S - 8, rg(), con, 0x5c, person));
    if (al()) return no('5c');
    if (price !== 0) {
      eax = u32(C(R, S - 4, rg(), 0x00764e80, con));
      m.w32(price, eax);
      const c = ebx = m.u32(u32(con + 8));
      eax = u32(C(R, S - 0x14, rg(), 0x005d8670, m.u32(u32(E - 0xc)), person, c, 0, 0xffffffff));
      eax = u32(div(u32(eax + m.u32(price)), 2));
      m.w32(price, eax);
    }
    setHow(2);
    if (rules !== 0) {
      eax = when;
      if (when !== 0) {                                           // untested
        eax = u32(C(R, S - 0x20, rg(), 0x00806b70, rules, u32(E - 8), team, person, 0, when, 0, 0));
        return yes('when-yes');                                   // untested
      }
    }
    return yes('yes');
  });

  // ---- 006c1920 --------------------------------------------------------------
  // (thiscall on the transfer object; person, team; ret 8): al = 0xff when
  // the club's wages do not allow the person (00759730), or the person is
  // on loan (vf 0x68, 0x6c); else the league's 008086b0 (0x50 without
  // rules). this at E-4; ebx, ebp, esi, edi saved at E-8 .. E-0x14.
  def(0x006c1920, 2, 'u32', (R, t, person, team) => {
    const m = R.m, E = R.sp;
    t = u32(t); person = u32(person); team = u32(team);
    const r0 = R.regs || {};
    m.w32(u32(E - 4), t);
    saveReg(R, u32(E - 8), 'ebx');
    saveReg(R, u32(E - 0xc), 'ebp');
    saveReg(R, u32(E - 0x10), 'esi');
    saveReg(R, u32(E - 0x14), 'edi');
    const S = u32(E - 0x14);
    let ebx = r0.ebx, ebp = 0, esi = r0.esi, eax = eaxIn(R);
    const rg = () => ({ ebx, ebp, esi, edi: person, eax });
    const no = l => { h('1920:' + l); return lo(eax, 0xff); };
    esi = eax = u32(C(R, S - 4, rg(), 0x007220f0, person));
    eax = u32(V(R, S - 4, rg(), person, 0xdc));
    if (eax !== 0) ebp = m.u32(u32(eax + 0x10));
    ebx = team;
    if (esi !== 0) {
      eax = lo(eax, m.u8(u32(team + 0x24)));
      if ((eax & 0xff) === 0) {
        m.w32(u32(S - 4), ebp);
        m.w32(u32(S - 8), esi);
        eax = u32(C(R, S - 0xc, rg(), 0x0074d2e0, team));
        eax = u32(C(R, S - 0xc, rg(), 0x00759730, eax, esi, ebp));
        if ((eax & 0xff) === 0) return no('wages');               // untested
      } else h('1920:team-kind');                                 // untested
    }
    eax = u32(V(R, S - 4, rg(), esi, 0x68));
    if ((eax & 0xff) !== 0) return no('68');                      // untested
    eax = u32(V(R, S - 4, rg(), esi, 0x6c));
    if ((eax & 0xff) !== 0) return no('6c');                      // untested
    eax = u32(C(R, S - 8, rg(), 0x006c02f0, t, team));
    if (eax === 0) { h('1920:no-rules'); return 0x50; }           // untested
    return u32(C(R, S - 0xc, rg(), 0x008086b0, eax, person, team));
  });

  // ---- 006cd820 --------------------------------------------------------------
  // (thiscall on the transfer object; person, team, a deal record, byte
  // *how; ret 0x10): al = 0xff when the deal cannot be made, else the
  // league's 00809700 (0x64 without rules); *how = the way of getting the
  // person: 0 by a normal offer (006caf50), 1 at the contract's end
  // (006c6d40), 2 / 3 now (006c0820), 0xff none. The deal: byte +0 the
  // kind, +0xc the money, +0x20, byte +0x26. The person's demands go to a
  // record at S+0x2c (0069a510; the wage S+0x3c). SEH; ebx, ebp, esi, edi
  // saved at S+0xc .. S (S = E-0xa0).
  def(0x006cd820, 4, 'u32', (R, t, person, team, deal, how) => {
    const m = R.m, E = R.sp;
    t = u32(t); person = u32(person); team = u32(team); deal = u32(deal); how = u32(how);
    const r0 = R.regs || {};
    const done = seh(R, E, 0x00a6d110);
    try {
      const S = u32(E - 0xa0);
      const wd = (o, v) => m.w32(u32(S + o), v);
      const wb = (o, v) => m.w8(u32(S + o), v);
      saveReg(R, u32(S + 0xc), 'ebx');
      saveReg(R, u32(S + 8), 'ebp');
      saveReg(R, u32(S + 4), 'esi');
      saveReg(R, S, 'edi');
      let ebx = r0.ebx, esi = 0, edi = r0.edi, eax = eaxIn(R);
      const ebp = person;
      const rg = () => ({ ebx, ebp, esi, edi, eax });
      const al = () => (eax & 0xff) !== 0;
      wd(0x20, t);
      wd(0x24, DATE_VT);
      m.w16(u32(S + 0x2a), 0x76c);
      m.w16(u32(S + 0x28), 0);
      wd(0x9c, 0);
      const D = u32(S + 0x2c);
      const player = eax = u32(C(R, S - 4, rg(), 0x007220f0, person));
      wd(0x10, player);
      C(R, S - 4, rg(), 0x00764e20, D);
      wd(0x2c, 0x00afbcbc);
      wd(0x88, 0);
      wb(0x8c, 0);
      wd(0x84, 0x00afbc8c);
      for (const o of [0x90, 0x71, 0x5c, 0x68]) wb(o, 0);
      wb(0x9c, 1);
      wb(0x16, 0x64);
      const people = () => (eax = u32(C(R, S - 4, rg(), 0x00722030, person)));
      eax = u32(V(R, S - 4, rg(), vb(m, people()), 0x98));
      if (eax !== 0) {
        eax = u32(V(R, S - 4, rg(), vb(m, people()), 0x98));
        eax = u32(V(R, S - 4, rg(), eax, 8));
      }
      edi = team;
      m.w8(how, 0xff);
      const club = sp => (eax = u32(C(R, sp, rg(), 0x0074d2e0, team)));
      const o = m.u32(u32(club(S - 4) + 0xd0));
      esi = deal;
      eax = u32(V(R, S - 0x10, rg(), o, 0x20, person, m.u8(deal), m.u8(u32(deal + 0x26))));
      wd(0x18, eax);
      eax = u32(C(R, S - 8, rg(), 0x00763e60, D, m.u8(u32(deal + 0x26))));
      const kind = m.u8(deal), a20 = m.u32(u32(deal + 0x20)), a1c = m.u32(u32(team + 0x1c));
      m.w32(u32(S - 4), kind);
      m.w32(u32(S - 8), a20);
      m.w32(u32(S - 0xc), 1);
      m.w32(u32(S - 0x10), a1c);
      eax = u32(C(R, S - 0x14, rg(), 0x00722030, person));
      eax = u32(C(R, S - 0x18, rg(), 0x0069a510, D, eax, a1c, 1, a20, kind));
      const fail = l => {
        h('d820:' + l);
        eax = u32(C(R, S - 4, rg(), 0x00522dc0, D));
        return lo(eax, 0xff);
      };
      const wage = m.u32(u32(S + 0x3c));
      ebx = wage;
      wd(0x1c, wage);
      if (m.u8(u32(team + 0x24)) === 0) {
        club(S - 4);
        eax = u32(C(R, S - 4, rg(), 0x00754ef0, eax));
        if ((wage | 0) > (eax | 0) && eax !== 0xffffffff) return fail('manager-wage');       // untested
        let f = f64(m, 0x00ab6d10);
        if ((wage | 0) < 0x2710) f -= f64(m, 0x00bee850) - (wage | 0) * f64(m, 0x00bfe1b8);
        else h('d820:big');
        if ((m.u32(u32(S + 0x18)) | 0) < (wage | 0) * f) return fail('budget');
      } else h('d820:team-kind');                                 // untested
      eax = u32(C(R, S - 8, rg(), 0x00722520, null, m.u8(deal)));
      if (al() && player !== 0 && m.u8(u32(team + 0x24)) === 0) {
        m.w32(u32(S - 4), wage);
        m.w32(u32(S - 8), player);
        club(S - 0xc);
        eax = u32(C(R, S - 0xc, rg(), 0x00759730, eax, player, wage));
        if (!al()) return fail('wages');                          // untested
      } else h('d820:no-wages');                                  // untested
      eax = u32(C(R, S - 0x14, rg(), 0x006caf50, null, team, person, 1, 1));
      if (al()) { h('d820:approach'); eax = how; m.w8(how, 0); }
      ebx = t;
      eax = u32(C(R, S - 0x18, rg(), 0x006c6d40, t, person, team, u32(S + 0x15), u32(S + 0x24), u32(S + 0x10)));
      if (!al()) wd(0x10, 0xffffffff);
      eax = u32(C(R, S - 0x18, rg(), 0x006c0820, t, person, team, u32(S + 0x17), u32(S + 0x18), 0));
      let now;
      const setNow = v => { now = v | 0; ebx = u32(v); };
      if (!al()) { setNow(-1); wd(0x18, 0xffffffff); } else setNow(m.u32(u32(S + 0x18)));
      const later = () => m.i32(u32(S + 0x10));
      const money = m.i32(u32(deal + 0xc));
      if (later() > money) { h('d820:later-dear'); wd(0x10, 0xffffffff); }
      if (now > money) { h('d820:now-dear'); setNow(-1); wd(0x18, 0xffffffff); }
      let useNow = false;
      if (later() !== -1) {
        if (now !== -1) {                                         // untested
          eax = u32(C(R, S - 8, rg(), 0x006797e0, null, deal));
          h('d820:both-' + (eax & 0xff));
          if ((eax & 0xff) === 2) setNow(div(now, 2));
          else if ((eax & 0xff) === 1) setNow(ftol(m.i32(u32(S + 0x18)) * f64(m, 0x00c025c8)));
          if (now < later()) { wd(0x10, 0xffffffff); useNow = now > -1; }
        }
      } else useNow = now > -1;
      if (useNow) { h('d820:now'); m.w8(how, m.u8(u32(S + 0x17))); }
      esi = how;
      if (later() > -1) { h('d820:later'); m.w8(how, m.u8(u32(S + 0x15))); }
      if (m.u8(how) === 0xff) return fail('none');                // untested
      eax = u32(C(R, S - 8, rg(), 0x006c02f0, m.u32(u32(S + 0x20)), team));
      let bl;
      if (eax !== 0) {
        bl = C(R, S - 0x14, rg(), 0x00809700, eax, person, team, m.u8(how), m.u32(u32(S + 0x1c))) & 0xff;
        h('d820:league-' + bl.toString(16));
      } else { bl = m.u8(u32(S + 0x16)); h('d820:no-rules'); }    // untested
      ebx = lo(ebx, bl);
      eax = u32(C(R, S - 4, rg(), 0x00522dc0, D));
      return lo(eax, bl);
    } finally { done(); }
  });

  const api = { PORTS: P, SPEC, HIT };
  if (node && module.exports) module.exports = api;
  else root.CMGameDayCde = api;
})(this);
