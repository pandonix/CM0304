// W2-CWG: 00777320 and 00776b30, the club finance object's own wage scale
// (a wage put right by the nation and the competition, for players and for
// staff), ported from cm0304.exe 4.1.5 by their disassembly
// (docs/game-day.md, W2-CWG).
//
//   00777320, 00776b30  (thiscall on the finance object: +8 the club, +0x6c
//             the wage budget, +0x74 the wages paid; the address of the
//             wage, which is written over; the competition or 0; the
//             nation or 0; the club's level, a word; a dword whose low byte
//             is the club's +0xa3; ret 0x14)
//   Both only call the nation's vf 8 (its kind), and 00777320 also the
//   finance object's vf 0x14 and 00754400.
//
// Conventions as in game-day-wag.js: a port is fn(R, ecx, ...stack
// arguments); E is its entry esp; callees are entered at the original's
// esp for the call with the callee-saved registers the original holds then
// (R.regs). x87 runs at 53-bit precision (JS doubles; a dword slot is a
// float); _ftol (00a40030) is inline; constants are read from .rdata by
// address. The original asks for the nation's kind again before each
// compare; the port asks once (vf 8, 00401230, returns the dword +4 and
// nothing here writes a nation).
// So the second tests of the kinds 0x307 (007784e0), 0x305 (00778657) and
// 0x313 (0077868d) can never hold, and the block 007784eb .. 0077863b is
// left out.
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const B = node ? require('./game-rules-base.js') : root.CMGameRulesBase;
  const { at, vat, withRegs, saveReg } = B;

  const u32 = v => v >>> 0;
  const i32 = v => v | 0;
  const i16 = v => (v << 16) >> 16;
  const i8 = v => (v << 24) >> 24;

  const P = {};
  const SPEC = {};
  function def(addr, args, ret, fn, extra) {
    P[addr] = fn;
    SPEC[addr] = Object.assign({ args, ret }, extra || {});
  }

  // the branches taken (labels; read by src/test/game-day-cwg.test.js)
  const HIT = new Set();
  const h = k => { HIT.add(k); };

  const dv = new DataView(new ArrayBuffer(8));
  function f64(m, a) {
    dv.setUint32(0, m.u32(u32(a)), true);
    dv.setUint32(4, m.u32(u32(a + 4)), true);
    return dv.getFloat64(0, true);
  }
  function f32(m, a) {
    dv.setUint32(0, m.u32(u32(a)), true);
    return dv.getFloat32(0, true);
  }
  function w32f(m, a, x) {
    dv.setFloat32(0, x, true);
    m.w32(u32(a), dv.getUint32(0, true));
  }
  function w64(m, a, x) {
    dv.setFloat64(0, x, true);
    m.w32(u32(a), dv.getUint32(0, true));
    m.w32(u32(a + 4), dv.getUint32(4, true));
  }
  // _ftol (00a40030): toward zero, the low dword of the 64-bit integer
  // (out of range or NaN: the integer indefinite, low dword 0)
  function ftol(x) {
    if (!Number.isFinite(x) || Math.abs(x) >= 9223372036854775808) return 0;
    const t = Math.trunc(x);
    if (Math.abs(t) < 2147483648) return t | 0;
    return Number(BigInt.asIntN(32, BigInt(t)));
  }

  // .rdata constants used in many places (named by their values)
  const TENTH = 0x00adb5f0, FIFTH = 0x00ab6eb0;      // the steps of the level's share
  const QUARTER = 0x00ab6c28, THREEQ = 0x00ab6d28, HALF = 0x00ab5ec8, P33 = 0x00bfc698, P35 = 0x00adb638;
  const LIM = 0x00ab62b8;                            // the most the share can be
  const P40 = 0x00bee850;
  const LEVEL = 0x00bf9588;                          // float: the club's level to a small number

  // ---- 00777320: players -----------------------------------------------------

  // What each kind of nation does, in the original's order of tests.
  //   at     the address of its block
  //   cap    ten times the squared level at most
  //   half   the wage scaled by this first
  //   share  [k, step, most, club, comp]: when the level is over ten times
  //          the nation's +0xa7, the wage's factor k becomes level / that
  //          byte * step * k, up to `most`; club: [limit, factor] pairs by
  //          the club's +0xa8; comp: [under, step], a competition whose
  //          +0x60 is under that caps a factor over QUARTER
  //   rate   [plain, well under its budget, club's level byte 2]
  //   over   [limit, k, base] tried in turn: a wage v over the limit is
  //          (v - limit) * (rate * k) + base (k 0: no k). `flag`: the same
  //          when the last argument's low byte is 1 (else `over`)
  const BIG = [[0x88b8, 0x00ab6d30]];
  const OV = t => [t, 0, t];
  const F1 = [[0x00c17460, P40, 0x00c174f0], OV(0x00bee830)];       // 00777fe3
  const F0 = [[0x00bf46b8, P40, 0x00bf46b8]];                      // 00778ef1
  const G1 = [OV(0x00adb6e8)], G0 = [OV(0x00bf46b8)];              // 00778ad6, 00778d15
  const COMMON = [QUARTER, HALF, P33];
  const NATIONS = [
    { kinds: [0x74], at: 0x0077736b, cap: 1, rate: [QUARTER, THREEQ, HALF],
      over: [[0x00beda60, P40, 0x00beda28], OV(0x00adb6f0)] },
    { kinds: [0x2fd, 0x308, 0x31c], at: 0x0077913a },
    { kinds: [0x186], at: 0x0077748b, cap: 1, rate: [QUARTER, THREEQ, HALF],
      over: [[0x00beda28, P40, 0x00be8df8], OV(0x00adb5e8)] },
    { kinds: [0x304], at: 0x00777575, share: [P35, FIFTH, LIM, [[0x88b8, 0x00ab6d30], [0x2710, 0x00adb5c8]], [5, FIFTH]],
      rate: COMMON, over: [[0x00bee880, P40, 0x00c17500], OV(0x00c174f8)] },
    { kinds: [0x31f], at: 0x0077770f, share: [P35, FIFTH, LIM, BIG, [0xa, TENTH]], rate: COMMON, over: [OV(0x00bfcd10)] },
    { kinds: [0x17b], at: 0x0077785d, rate: COMMON, over: [OV(0x00beda60)] },
    { kinds: [0x319], at: 0x007778e8, share: [QUARTER, FIFTH, LIM, BIG, [0xa, TENTH]], rate: [QUARTER, THREEQ, HALF], over: [OV(0x00bee870)] },
    { kinds: [0x301], at: 0x00777a3a, share: [THREEQ, TENTH, LIM], rate: [QUARTER, THREEQ, HALF], over: [OV(0x00beda60)] },
    { kinds: [0x303], at: 0x00777afc, share: [THREEQ, TENTH, LIM], rate: [QUARTER, THREEQ, HALF], over: [OV(0x00bee870)] },
    { kinds: [0x310], at: 0x00777bee, share: [THREEQ, TENTH, LIM], rate: [QUARTER, THREEQ, HALF], over: [OV(0x00bfe078)] },
    { kinds: [0x31d], at: 0x00777cb0, share: [QUARTER, TENTH, LIM], rate: [FIFTH, HALF, P33], over: [OV(0x00adb7e8)], flag: G1 },
    { kinds: [0x317], at: 0x00777ddd, share: [0x00adb628, TENTH, LIM], rate: [FIFTH, THREEQ, P35], over: [OV(0x00c17468)],
      float: 0x00c13d24 },                           // compared with the float there
    { kinds: [0x321, 0x6f, 0x315, 0x86, 0x311, 0x59b], at: 0x00778fe7, rate: [TENTH, FIFTH, 0x00adb5d8],
      over: [[0x00c17490, HALF, 0x00c17488], [0x00bee830, 0, 0x00c17480], [0x00bf46b8, 0x00becc58, 0x00bf46b8, 'after']],
      flag: [[0x00c17478, 0, 0x00c17470], [0x00bf46b8, 0, 0x00bf46b8, 'twice']] },
    { kinds: [0x70], at: 0x00777f37, share: [P35, TENTH, THREEQ], rate: [QUARTER, P35, 0x00ae5260], over: F1 },
    { kinds: [0x322], at: 0x00778031, share: [HALF, TENTH, THREEQ], rate: COMMON, over: F0, flag: F1 },
    { kinds: [0x313, 0x307], at: 0x00778f61, half: HALF, rate: [HALF, THREEQ, 0x00bee840], over: [OV(0x00c17468)] },
    { kinds: [0x316, 0x305, 0x320, 0x23f], at: 0x00778e3b, share: [P35, TENTH, THREEQ], rate: COMMON, over: F0, flag: F1 },
    { kinds: [0x2fc, 0x312], at: 0x00778d49, share: [HALF, TENTH, LIM], rate: COMMON, over: F0,
      flag: [[0x00adb6e8, P40, 0x00adb6e8]] },
    { kinds: [0x2d], at: 0x0077818d, share: [0x00bee848, TENTH, LIM], rate: [0x00ae5260, HALF, P40],
      over: [[0x00bf46b8, 0x00bfdc18, 0x00bf46b8]], flag: [[0x00c174e8, HALF, 0x00c174e8]] },
    { kinds: [0x87, 0x81], at: 0x00778ca4, hundred: 1, rate: [FIFTH, HALF, P35], over: G0, flag: G1 },
    { kinds: [0x2f5], at: 0x007782ee, share: [HALF, TENTH, LIM], rate: [0x00bfe288, HALF, P33], over: G0, flag: G1 },
    { kinds: [0x7d], at: 0x007783ae, share: [P35, TENTH, LIM], rate: COMMON, over: F0,
      flag: [[0x00c174e0, P40, 0x00c174d8], [0x00bf46b8, 0x00beda10, 0x00bf46b8]] },
    { kinds: [0x300], at: 0x00778b0a, share: [QUARTER, TENTH, LIM], rate: COMMON,
      over: [[0x00c174b0, P40, 0x00c174a8], [0x00adb7d0, 0x00c01cc0, 0x00adb7d0]],
      flag: [[0x00c174a0, P40, 0x00c13cd0], [0x00c17498, 0x00c01cc0, 0x00c17498]] },
    { kinds: [0x314, 0x2f9], at: 0x00778a20, share: [HALF, TENTH, LIM], rate: [FIFTH, HALF, P35], over: G0, flag: G1 },
    { kinds: [0x673], at: 0x007786aa, share: [QUARTER, TENTH, LIM], rate: [TENTH, QUARTER, 0x00adb5d8], over: [OV(0x00beda28)] },
    { kinds: [0x671], at: 0x0077879b, share: [QUARTER, TENTH, LIM], club671: 1, rate: COMMON,
      over: [[0x00c174c8, P40, 0x00c174c0], OV(0x00c174b8)] },
    { kinds: [0x6e], at: 0x00778928, half: 0x00ae5260, rate: COMMON, over: [[0x00be8df0, 0, 0x00bfde18]], below: HALF },
  ];
  const OTHER = { at: 0x007789b4, half: 0x00ae5260, rate: COMMON, over: [OV(0x00bfe078)] };
  const BY_KIND = new Map();
  for (const n of NATIONS) for (const k of n.kinds) BY_KIND.set(k, n);

  // The frame: ebp = E-4; S = (E-4 & ~7) - 0x20 is esp in the body, edi,
  // esi, ebx saved at S, S+4, S+8 (S+0xc is not written). S+0x10 the wage
  // (float), S+0x14 the level's share (dword), S+0x18 a dword for the FPU,
  // then a double: the competition's cap, then the rate.
  def(0x00777320, 5, 'u32', (R, fin, out, comp, nat, level, last) => {
    const m = R.m, E = R.sp;
    fin = u32(fin); out = u32(out); comp = u32(comp); nat = u32(nat);
    saveReg(R, u32(E - 4), 'ebp');
    const S = u32(((E - 4) & ~7) - 0x20);
    const K = a => f64(m, a);
    const w = (n, v) => m.w32(u32(S + n), v);
    const wage = () => f32(m, S + 0x10);
    const setWage = x => w32f(m, S + 0x10, x);
    const c32 = (o, n) => i32(m.u32(u32(o + n)));
    saveReg(R, u32(S + 8), 'ebx');
    saveReg(R, u32(S + 4), 'esi');
    setWage(i32(m.u32(out)));
    saveReg(R, S, 'edi');
    if (nat === 0) { h('9148:nation'); return out; }
    w(0x18, i16(level));
    const share = ftol(i16(level) * f32(m, LEVEL));
    const r = { eax: u32(share), ebx: fin, ebp: u32(E - 4), esi: nat, edi: u32(share) };
    const call = f => u32(withRegs(R, r, f));
    const end = x => { const v = ftol(x); m.w32(out, v); return u32(v); };

    const kind = call(() => vat(R, u32(S - 4), nat, 8));
    const N = BY_KIND.get(kind) || OTHER;
    const id = (N.at & 0xffff).toString(16);
    h(id);
    if (!N.over) return end(wage());

    // the wage before the rate
    const d = i16(share);
    if (N.cap) {
      const v = Math.imul(Math.imul(d, d), 10);
      w(0x18, v);
      if (wage() > v) { h(id + ':cap'); setWage(v); }
    }
    if (N.share) {
      const [k, step, most, byClub, byComp] = N.share;
      const n = i8(m.u8(u32(nat + 0xa7)));
      let q = K(k);
      w(0x14, d);
      r.esi = u32(n * 10);
      if (d > n * 10) {
        h(id + ':share');
        w(0x18, n < 1 ? 1 : n);
        q = d / i32(m.u32(u32(S + 0x18))) * K(step) * K(k);
        const club = m.u32(u32(fin + 8));
        if (byClub && club !== 0) {
          const j = byClub.findIndex(x => c32(club, 0xa8) > x[0]);
          if (j >= 0) { h(id + ':club' + j); q *= K(byClub[j][1]); }
        }
        if (q > K(most)) { h(id + ':most'); q = K(most); }
        if (byComp && comp !== 0) {
          const x = i16(m.u16(u32(comp + 0x60)));
          if (x < byComp[0] && q > K(QUARTER)) {
            w(0x18, x);
            w64(m, S + 0x18, x * K(byComp[1]));
            h(id + ':comp');
            if (q > f64(m, S + 0x18)) { h(id + ':comp-cap'); q = f64(m, S + 0x18); }
          }
        }
      }
      if (N.club671) {
        const club = m.u32(u32(fin + 8));
        if (club !== 0) {
          const v = c32(club, 0xa8);
          if (v > 0x7ef4) { h('880a'); q *= K(0x00bee8e8); }
          else if (v > 0x61a8) { h('8819'); q += q; }
          else if (v > 0x445c) { h('8826'); q *= K(0x00ab6d30); }
          if (q > K(LIM)) { h('8839'); q = K(LIM); }
        }
      }
      setWage(wage() * q);
    }
    if (N.hundred && i32(m.u32(out)) > 0x64) {
      h('8cac');
      setWage((wage() - K(0x00adb7d0)) * K(QUARTER) + K(0x00adb7d0));
    }
    if (N.half) setWage(wage() * K(N.half));

    // the rate: how much of what is over the limit counts
    const rate = v => w64(m, S + 0x18, K(v));
    rate(N.rate[0]);
    if ((call(() => vat(R, u32(S - 4), fin, 0x14)) & 0xff) === 1
      && i32(c32(fin, 0x6c) - c32(fin, 0x74)) > 0xf4240) {
      h(id + ':rich');
      if (N.below) return over6e(K(N.rate[1]));      // 0x6e keeps it on the FPU stack
      rate(N.rate[1]);
    } else if ((call(() => at(R, u32(S - 4), 0x00754400, m.u32(u32(fin + 8)))) & 0xff) === 2) {
      h(id + ':two');
      if (N.below) return over6e(K(N.rate[2]));
      rate(N.rate[2]);
    } else if (N.below) return over6e(f64(m, S + 0x18));

    function over6e(q) {
      const [t, , base] = N.over[0];
      if (wage() > K(t)) { h('8970'); return end((wage() - K(t)) * q + K(base)); }
      h('8995');
      return end(wage() * K(N.below));
    }

    const f = (last & 0xff) === 1;
    if (N.flag) h(id + ':flag' + (f ? 1 : 0));
    const v = wage(), q = f64(m, S + 0x18);
    const list = f && N.flag ? N.flag : N.over;
    for (let j = 0; j < list.length; j++) {
      const [t, k, base, how] = list[j];
      if (!(v > (N.float ? f32(m, N.float) : K(t)))) continue;
      h(id + (N.flag ? ':flag' + (f ? 1 : 0) : '') + ':over' + j);
      let x = v - K(t);
      if (how === 'after') x = x * q * K(k);         // 007790af: the two in turn
      else if (how === 'twice') { x *= q; x += x; }
      else x *= k ? q * K(k) : q;
      return end(x + K(base));
    }
    h(id + (N.flag ? ':flag' + (f ? 1 : 0) : '') + ':under');
    return end(v);
  });

  // ---- 00776b30: staff -------------------------------------------------------

  // As above with one rate a limit: [limit, rate, base]. The factor is not
  // rounded to a float after the share.
  const SQ = t => [t, QUARTER, t];
  const STAFF = [
    { kinds: [0x74, 0x186], at: 0x00777296, over: [[0x00beda60, TENTH, 0x00beda28], SQ(0x00adb6f0)] },
    { kinds: [0x2fd, 0x308, 0x31c], at: 0x007772fc, over: [] },
    { kinds: [0x319], at: 0x00776bd4, share: [0x00adb628, FIFTH], clubComp: 1, over: [SQ(0x00bee870)] },
    { kinds: [0x301], at: 0x00776cdc, share: [THREEQ, TENTH], over: [SQ(0x00beda60)] },
    { kinds: [0x303], at: 0x00776d82, share: [THREEQ, TENTH], over: [SQ(0x00bee870)] },
    { kinds: [0x310], at: 0x00776e28, share: [THREEQ, TENTH], over: [SQ(0x00bfe078)] },
    { kinds: [0x317], at: 0x00776ece, share: [0x00adb628, TENTH], over: [SQ(0x00c17468)], float: 0x00c13d24 },
    { kinds: [0x86, 0x6f], at: 0x0077725d, over: [SQ(0x00bf46b8)] },
    { kinds: [0x321, 0x315, 0x311, 0x59b], at: 0x007771e7, over: [SQ(0x00adb6e8)], flag: [[0x00c17450, HALF, 0x00c17450]] },
    { kinds: [0x70, 0x322, 0x87, 0x81, 0x316, 0x305, 0x320, 0x23f, 0x31d, 0x304, 0x31f, 0x671, 0x673, 0x307, 0x2f5, 0x2d,
      0x313, 0x2fc, 0x312, 0x300, 0x314, 0x2f9], at: 0x00777175, over: [SQ(0x00adb6e8)],
    flag: [[0x00c17460, QUARTER, 0x00c17458], [0x00bee830, HALF, 0x00bee830]] },
  ];
  const STAFF_OTHER = { at: 0x00777166, half: HALF, over: [SQ(0x00bfe078)] };
  const STAFF_BY = new Map();
  for (const n of STAFF) for (const k of n.kinds) STAFF_BY.set(k, n);

  // The frame: S = E-0x18: edi, esi, ebp, ebx saved at S, S+4, S+8, S+0xc,
  // a double at S+0x10 (the competition's cap). The argument slots are used
  // again: E+4 the wage (float), E+0x10 the level, then a dword for the
  // FPU, E+0x14 the level's share or the competition's word.
  def(0x00776b30, 5, 'u32', (R, fin, out, comp, nat, level, last) => {
    const m = R.m, E = R.sp;
    fin = u32(fin); out = u32(out); comp = u32(comp); nat = u32(nat);
    const K = a => f64(m, a);
    const w = (n, v) => m.w32(u32(E + n), v);
    const d32 = n => i32(m.u32(u32(E + n)));
    const wage = () => f32(m, E + 4);
    saveReg(R, u32(E - 0xc), 'ebx');
    saveReg(R, u32(E - 0x10), 'ebp');
    w(0x10, i16(level));
    saveReg(R, u32(E - 0x14), 'esi');
    const w0 = i32(m.u32(out));
    saveReg(R, u32(E - 0x18), 'edi');
    w32f(m, E + 4, w0);
    const share = ftol(d32(0x10) * f32(m, LEVEL));
    if (nat === 0) { h('7308:nation'); return u32(share); }
    const r = { eax: u32(share), ebx: fin, ebp: out, esi: nat, edi: u32(share) };
    const end = x => { const v = ftol(x); m.w32(out, v); return u32(v); };

    const kind = u32(withRegs(R, r, () => vat(R, u32(E - 0x1c), nat, 8)));
    const N = STAFF_BY.get(kind) || STAFF_OTHER;
    const id = (N.at & 0xffff).toString(16);
    h(id);
    let v = wage();
    if (N.share) {
      const [k, step] = N.share;
      const n = i8(m.u8(u32(nat + 0xa7))), d = i16(share);
      let q = K(k);
      w(0x14, d);
      if (d > n * 10) {
        h(id + ':share');
        w(0x10, n < 1 ? 1 : n);
        q = d / d32(0x10) * K(step) * K(k);
        const club = m.u32(u32(fin + 8));
        if (N.clubComp && club !== 0 && i32(m.u32(u32(club + 0xa8))) > 0x88b8) { h('6c31'); q *= K(0x00ab6d30); }
        if (q > K(LIM)) { h(id + ':most'); q = K(LIM); }
        if (N.clubComp && comp !== 0) {
          const x = i16(m.u16(u32(comp + 0x60)));
          if (x < 0xa && q > K(QUARTER)) {
            h('6c6b');
            w(0x14, x);
            w64(m, E - 8, x * K(TENTH));
            if (q > f64(m, E - 8)) { h('6c8b'); q = f64(m, E - 8); }
          }
        }
      }
      v = q * v;
    } else if (N.half) v *= K(N.half);
    const f = (last & 0xff) === 1;
    const lab = id + (N.flag ? ':flag' + (f ? 1 : 0) : '');
    const list = f && N.flag ? N.flag : N.over;
    for (let j = 0; j < list.length; j++) {
      const [t, k, base] = list[j];
      if (!(v > (N.float ? f32(m, N.float) : K(t)))) continue;
      h(lab + ':over' + j);
      return end((v - K(t)) * K(k) + K(base));
    }
    h(lab + ':under');
    return end(v);
  });

  const API = { PORTS: P, SPEC, HIT, KINDS: [...BY_KIND.keys()], STAFF_KINDS: [...STAFF_BY.keys()] };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else root.CMGameDayCwg = API;
})(typeof globalThis !== 'undefined' ? globalThis : this);
