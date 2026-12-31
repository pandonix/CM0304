// W2-WG: the world-side getters a MATCH set-up (008e97c0, W2-MB) asks
// (docs/game-day.md, W2-WG section), ported from cm0304.exe 4.1.5 by its
// disassembly.
//
//   006df410  the match's grade bytes from the competition's rating table
//             (00428b40 calls it on the object at the key 00d0d316)
//   006de940  a value by kind from the fixture's day (the switch tables
//             006dea94 / 006deab0 written as tables)
//   0079bf30 .. 0079c1b0  the rating record's small sums by row
//
// Conventions as in game-day-hnp.js: a port is fn(R, ecx, ...stack
// arguments); E is its entry esp; callees are entered at the original's
// esp for the call (`at` / `vat` of game-rules-base.js) with the
// callee-saved registers the original holds then (R.regs); this
// function's own saves are written from the register shadow. Branches the
// day of save 222 does not take are ported from the disassembly and marked
// "untested".
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const B = node ? require('./game-rules-base.js') : root.CMGameRulesBase;
  const { at, vat, withRegs, saveReg } = B;

  const u32 = v => v >>> 0;
  const i16 = v => (v << 16) >> 16;
  const i8 = v => (v << 24) >> 24;
  const lo = (r, b) => u32((r & ~0xff) | (b & 0xff));

  const P = {};
  const SPEC = {};
  function def(addr, args, ret, fn, extra) {
    P[addr] = fn;
    SPEC[addr] = Object.assign({ args, ret }, extra || {});
  }

  const C = (R, sp, regs, addr, ecx, ...args) => withRegs(R, regs, () => at(R, u32(sp), addr, ecx, ...args));
  const V = (R, sp, regs, obj, slot, ...args) => withRegs(R, regs, () => vat(R, u32(sp), u32(obj), slot, ...args));

  const DAY = 0x00d54f9c;

  // ---- 0079bf30 .. 0079c1b0: the rating record's sums ----------------------
  // (thiscall on a record of rows of 0x14 bytes; row; ret 4). The row is
  // the low byte of the argument, sign-extended. Bytes are added as the
  // original does: an `add al` changes only the low byte, an `add eax`
  // the whole register.
  const rowOf = (R, r, k) => u32(r + 20 * i8(k));
  const sb = (R, a) => R.m.i8(u32(a));
  const ub = (R, a) => R.m.u8(u32(a));
  // eax with its low byte plus b (add al, b)
  const addAl = (eax, b) => lo(eax, (eax & 0xff) + b);

  // 0079bf30: by the short argument against the four limits +0x1c, +0x30,
  // +0x44, +0x58 (signed): 3, 0, 1, then 2 or 3. eax: the argument's high
  // half is kept (mov ax).
  def(0x0079bf30, 1, 1, (R, r, v) => {
    const m = R.m, x = i16(v);
    const hi = u32(v) & 0xffff0000;
    if (x < i16(m.u16(u32(r + 0x1c)))) return u32(hi | 3);
    if (x < i16(m.u16(u32(r + 0x30)))) return u32(hi | 0);
    if (x < i16(m.u16(u32(r + 0x44)))) return u32(hi | 1);
    return u32(hi | (x >= i16(m.u16(u32(r + 0x58))) ? 3 : 2));
  });
  // 0079bf70: byte +0x1e of the row (eax: 5 * row, low byte replaced)
  def(0x0079bf70, 1, 1, (R, r, k) => lo(u32(5 * i8(k)), ub(R, rowOf(R, r, k) + 0x1e)));
  // 0079bf80: u8 +0x1f + i8 +0x1e
  def(0x0079bf80, 1, 4, (R, r, k) => {
    const w = rowOf(R, r, k);
    return u32(ub(R, w + 0x1f) + sb(R, w + 0x1e));
  });
  // 0079bfa0: i8 +0x1e, al += +0x1f, then + u8 +0x1f
  def(0x0079bfa0, 1, 4, (R, r, k) => {
    const w = rowOf(R, r, k), c = ub(R, w + 0x1f);
    return u32(addAl(u32(sb(R, w + 0x1e)), c) + c);
  });
  // 0079bfc0: (u8 +0x1f) al += +0x1e, then + i8 +0x21
  def(0x0079bfc0, 1, 4, (R, r, k) => {
    const w = rowOf(R, r, k);
    return u32(addAl(ub(R, w + 0x1f), ub(R, w + 0x1e)) + sb(R, w + 0x21));
  });
  // 0079bfe0: (u8 +0x21) al += +0x1f, al += +0x1e, then + i8 +0x22
  def(0x0079bfe0, 1, 4, (R, r, k) => {
    const w = rowOf(R, r, k);
    let a = addAl(ub(R, w + 0x21), ub(R, w + 0x1f));
    a = addAl(a, ub(R, w + 0x1e));
    return u32(a + sb(R, w + 0x22));
  });
  // 0079c010: byte +0x23 of the row
  def(0x0079c010, 1, 1, (R, r, k) => lo(u32(5 * i8(k)), ub(R, rowOf(R, r, k) + 0x23)));
  // 0079c020: u8 +0x24 + i8 +0x23
  def(0x0079c020, 1, 4, (R, r, k) => {
    const w = rowOf(R, r, k);
    return u32(ub(R, w + 0x24) + sb(R, w + 0x23));
  });
  // 0079c040: (u8 +0x24) al += +0x23, then + i8 +0x25
  def(0x0079c040, 1, 4, (R, r, k) => {
    const w = rowOf(R, r, k);
    return u32(addAl(ub(R, w + 0x24), ub(R, w + 0x23)) + sb(R, w + 0x25));
  });
  // 0079c060: (u8 +0x25) al += +0x24, al += +0x23, then + i8 +0x26
  def(0x0079c060, 1, 4, (R, r, k) => {
    const w = rowOf(R, r, k);
    let a = addAl(ub(R, w + 0x25), ub(R, w + 0x24));
    a = addAl(a, ub(R, w + 0x23));
    return u32(a + sb(R, w + 0x26));
  });
  // 0079c090: (u8 +0x26) al += +0x25, +0x24, +0x23, then + i8 +0x27
  def(0x0079c090, 1, 4, (R, r, k) => {
    const w = rowOf(R, r, k);
    let a = addAl(ub(R, w + 0x26), ub(R, w + 0x25));
    a = addAl(a, ub(R, w + 0x24));
    a = addAl(a, ub(R, w + 0x23));
    return u32(a + sb(R, w + 0x27));
  });
  // 0079c0c0: byte +0x28 of the row ((row + 2) * 20); eax: 5 * (row + 2),
  // low byte replaced
  def(0x0079c0c0, 1, 1, (R, r, k) => {
    const j = u32(5 * (i8(k) + 2));
    return lo(j, ub(R, u32(r + 4 * j)));
  });
  // 0079c0e0 .. 0079c1b0: i8 +0x28, then al += the bytes +0x29 .. +0x28+n-1
  // (from the highest down), then + the last byte, signed for n = 1 and
  // unsigned otherwise
  function sum28(R, r, k, n) {
    const w = rowOf(R, r, k);
    let a = u32(sb(R, w + 0x28));
    if (n === 1) return u32(a + sb(R, w + 0x29));
    for (let j = n - 1; j >= 1; j--) a = addAl(a, ub(R, w + 0x28 + j));
    return u32(a + ub(R, w + 0x28 + n));
  }
  def(0x0079c0e0, 1, 4, (R, r, k) => sum28(R, r, k, 1));
  def(0x0079c100, 1, 4, (R, r, k) => sum28(R, r, k, 2));
  def(0x0079c120, 1, 4, (R, r, k) => sum28(R, r, k, 3));
  def(0x0079c150, 1, 4, (R, r, k) => sum28(R, r, k, 4));
  def(0x0079c180, 1, 4, (R, r, k) => sum28(R, r, k, 5));
  def(0x0079c1b0, 1, 4, (R, r, k) => sum28(R, r, k, 6));

  // ---- 006de940 -------------------------------------------------------------
  // (thiscall, this unused; kind, fixture; ret 8). esi, edi saved at E-4,
  // E-8. The base is the fixture's i16 +0x28 plus its +0x58 (the game day
  // i16 00d54f9c without a fixture); by the kind (sign-extended byte, 0..6,
  // anything else as 3) cl = base % d + c (signed remainders, the low
  // byte). With a fixture whose byte +0x2c (v) is not 0: when
  // ((v-1)/4 + 6) * 100 + ((v-1)%4) * 15 is above 1800 (as a short), cl
  // -= 3 and is raised to the kind's floor c. al = cl.
  //   kind: 0     1     2    3/other  4     5     6
  //   d:    6     9     7    9        8     7     6
  //   c:    3    -5     8    0xe      0x16  0x1d  0x23
  const KD = [6, 9, 7, 9, 8, 7, 6];
  const KC = [3, -5, 8, 0xe, 0x16, 0x1d, 0x23];
  def(0x006de940, 2, 1, (R, _, kind, fx) => {
    const m = R.m, E = R.sp;
    saveReg(R, u32(E - 4), 'esi');
    saveReg(R, u32(E - 8), 'edi');
    fx = u32(fx);
    let eax;
    if (fx !== 0 && u32(fx + 0x24) !== 0) eax = (i16(m.u16(u32(fx + 0x28))) + m.u32(u32(fx + 0x58))) | 0;
    else eax = i16(m.u16(DAY));                                              // untested
    const k = i8(kind);
    const j = (k < 0 || k > 6) ? 3 : k;                                      // untested: k outside 0..6
    const d = KD[j];
    const rem = eax % d;                                                     // idiv / the and-mask: signed
    if (d !== 8) eax = Math.trunc(eax / d);                                  // idiv leaves the quotient in eax
    let cl = (rem + KC[j]) & 0xff;
    if (fx !== 0) {
      const v = m.u8(u32(fx + 0x2c));
      if (v !== 0) {
        const s = i8(v) - 1;
        eax = u32(((Math.trunc(s / 4) + 6) * 100 + (s % 4) * 15) | 0);
        if (i16(eax) > 0x708) {
          cl = (cl - 3) & 0xff;
          if (i8(cl) < KC[j]) cl = KC[j] & 0xff;
        }
      }
    }
    return lo(u32(eax), cl);
  });

  // ---- 006df410 -------------------------------------------------------------
  // (thiscall on the competitions' rating object (the key 00d0d316); out,
  // fixture; ret 8). Fills the four bytes at out from the table +0x18
  // (four bytes per competition: the limits for out[0], out[1], out[2] and
  // out[3] itself) and the competition's rating record. Frame: two locals
  // (E-8: the record's row byte, E-4: the competition's index), ebp, esi
  // saved at E-0xc, E-0x10; ebx, edi at E-0x14, E-0x18 once the list +0x10
  // is not empty.
  //   - the competition: the fixture's +8 +0x20, else its club +0x10
  //     through 0074f9c0 (+0x20) or 0074d2f0 (+0xa0); none: out[3] = 0;
  //     otherwise out[3] = the table's byte 3 for its index (+8);
  //   - the record: the competition's +0x30, its +0x20 +0xa0 +0x30, or the
  //     list's first element (its vf +0x24 (0)); none: return;
  //   - the row: 0079bf30 of the fixture's short +0x28;
  //   - without a competition: out[0] = out[1] = 0, out[2] = 006de940(2);
  //   - else out[0] (4, 3, 2, 1, 0) and out[1] (5, 3, 1, 2, 0) by the
  //     first sum the table byte exceeds, out[2] = 006de940 of the first
  //     kind whose sum exceeds the table byte (1, 0, 2, 3, 4, 5, 6, else 3);
  //   - when out[2] is negative: out[1] 1 -> 6; 2 or 3 -> 6, 7, 8 by out[3]
  //     (0, 1, other); 5 -> 8, 7, 9.
  def(0x006df410, 2, 4, (R, o, out, fx) => {
    const m = R.m, E = R.sp;
    o = u32(o); out = u32(out); fx = u32(fx);
    saveReg(R, u32(E - 0xc), 'ebp');
    saveReg(R, u32(E - 0x10), 'esi');
    const lst = m.u32(u32(o + 0x10));
    if (lst === 0) return 0;                                                 // untested
    const inner = m.u32(lst);
    if (m.u32(u32(inner + 8)) === 0) return inner;                           // untested
    saveReg(R, u32(E - 0x14), 'ebx');
    saveReg(R, u32(E - 0x18), 'edi');
    const regs = Object.assign({}, R.regs, { ebp: o });
    const S = u32(E - 0x1c);                                                 // a call with no arguments
    let esi = 0;
    const c8 = fx !== 0 ? m.u32(u32(fx + 8)) : 0;
    if (fx !== 0 && c8 !== 0) esi = m.u32(u32(c8 + 0x20));
    if (esi === 0) {                                                         // untested from here to the else
      if (fx === 0) throw new Error('006df410: a null fixture (the original reads address 0x10)');
      const club = () => m.u32(u32(fx + 0x10));
      const r = Object.assign({}, regs, { edi: fx, esi: 0 });
      if (club() !== 0) {
        if (u32(C(R, S, r, 0x0074f9c0, club())) !== 0
          && m.u32(u32(u32(C(R, S, r, 0x0074f9c0, club())) + 0x20)) !== 0) {
          esi = m.u32(u32(u32(C(R, S, r, 0x0074f9c0, club())) + 0x20));
        } else if (u32(C(R, S, r, 0x0074d2f0, club())) !== 0
          && m.u32(u32(u32(C(R, S, r, 0x0074d2f0, club())) + 0xa0)) !== 0) {
          esi = m.u32(u32(u32(C(R, S, r, 0x0074d2f0, club())) + 0xa0));
        }
      }
    }
    const T = () => m.u32(u32(o + 0x18));
    let edi = 0, haveRec = false;
    if (esi !== 0) {
      m.w8(u32(out + 3), m.u8(u32(T() + 4 * m.u32(u32(esi + 8)) + 3)));
      edi = m.u32(u32(esi + 0x30));
      if (edi !== 0) haveRec = true;
      else {
        const a = m.u32(u32(esi + 0x20));
        const b = a !== 0 ? m.u32(u32(a + 0xa0)) : 0;
        const c = b !== 0 ? m.u32(u32(b + 0x30)) : 0;
        if (c !== 0) { edi = c; haveRec = true; }
      }
    } else {
      m.w8(u32(out + 3), 0);                                                 // untested
    }
    if (!haveRec) {                                                          // untested
      const n = m.u32(u32(inner + 8)) | 0;
      if (n <= 0) return u32(n);
      edi = u32(V(R, u32(E - 0x20), Object.assign({}, regs, { esi, ebx: out, edi }), inner, 0x24, 0));
      if (edi === 0) return 0;
    }
    // the row
    const row = C(R, u32(E - 0x20), Object.assign({}, regs, { esi, ebx: out, edi }), 0x0079bf30, edi, i16(m.u16(u32(fx + 0x28))) | 0);
    m.w8(u32(E - 8), row);
    const kindCall = (k, rr) => {
      const v = C(R, u32(E - 0x24), rr, 0x006de940, o, k, fx);
      m.w8(u32(out + 2), v);
      return v;
    };
    let eax;
    if (esi === 0) {                                                         // untested
      m.w8(out, 0);
      m.w8(u32(out + 1), 0);
      eax = kindCall(2, Object.assign({}, regs, { esi, ebx: out, edi }));
    } else {
      const ebx = m.u32(u32(E - 8));
      const rr = Object.assign({}, regs, { esi, ebx, edi });
      const idx = () => { const i = m.u32(u32(esi + 8)); m.w32(u32(E - 4), i); return i; };
      const sum = a => C(R, u32(E - 0x20), rr, a, edi, ebx);
      // the table byte j for the competition, against a sum (signed bytes)
      const tb = (i, j) => i8(m.u8(u32(T() + 4 * i + j)));
      const gt = (i, j, v) => tb(i, j) > i8(v);
      let i = idx();
      if (gt(i, 0, sum(0x0079bfe0))) m.w8(out, 4);
      else {
        i = idx();
        if (gt(i, 0, sum(0x0079bfc0))) m.w8(out, 3);
        else {
          i = idx();
          if (gt(i, 0, sum(0x0079bfa0))) m.w8(out, 2);
          else {
            i = idx();
            if (gt(i, 0, sum(0x0079bf80))) m.w8(out, 1);
            else {
              idx();
              sum(0x0079bf70);
              m.w8(out, 0);
            }
          }
        }
      }
      i = idx();
      if (gt(i, 1, sum(0x0079c090))) m.w8(u32(out + 1), 5);
      else {
        i = idx();
        if (gt(i, 1, sum(0x0079c060))) m.w8(u32(out + 1), 3);
        else {
          i = idx();
          if (gt(i, 1, sum(0x0079c020))) m.w8(u32(out + 1), 1);
          else {
            i = idx();
            if (gt(i, 1, sum(0x0079c040))) m.w8(u32(out + 1), 2);
            else {
              i = idx();
              sum(0x0079c010);                                               // compared, both ways 0
              m.w8(u32(out + 1), 0);
            }
          }
        }
      }
      // out[2]: the first kind whose sum the table byte is below
      const lt = (a) => { const j = idx(); return tb(j, 2) < i8(sum(a)); };
      let k = 3;
      if (lt(0x0079c0c0)) k = 1;
      else if (lt(0x0079c0e0)) k = 0;
      else if (lt(0x0079c100)) k = 2;
      else if (lt(0x0079c120)) k = 3;
      else if (lt(0x0079c150)) k = 4;
      else if (lt(0x0079c180)) k = 5;
      else {
        // 0079c1b0: esi becomes the index (no local written)
        const j = m.u32(u32(esi + 8));
        const r2 = Object.assign({}, rr, { esi: j });
        const v = C(R, u32(E - 0x20), r2, 0x0079c1b0, edi, ebx);
        if (tb(j, 2) < i8(v)) k = 6;
        eax = kindCall(k, r2);
        return tail(eax);
      }
      eax = kindCall(k, rr);
    }
    return tail(eax);
    function tail(v) {
      if (i8(m.u8(u32(out + 2))) >= 0) return u32(v);
      const b1 = m.u8(u32(out + 1));
      const b3 = i8(m.u8(u32(out + 3)));
      if (b1 === 1) { m.w8(u32(out + 1), 6); return lo(v, 1); }
      if (b1 === 2 || b1 === 3) {
        if (b3 === 0) m.w8(u32(out + 1), 6);
        else if (b3 === 1) m.w8(u32(out + 1), 7);
        else m.w8(u32(out + 1), 8);
        return u32(b3 - 1 + (b3 === 0 ? 1 : 0));
      }
      if (b1 === 5) {
        if (b3 === 0) m.w8(u32(out + 1), 8);
        else if (b3 === 1) m.w8(u32(out + 1), 7);
        else m.w8(u32(out + 1), 9);
        return u32(b3 === 0 ? 0 : b3 - 1);
      }
      return lo(v, b1);
    }
  });

  // ---- 007af630 -------------------------------------------------------------
  // (thiscall on a FIXTURE): the rules object for the fixture. esi saved at
  // E-4 (edi at E-8 from 007af731). The competition (+4) answers when its
  // vf +0x100 gives non-zero (asked twice, the second a tail jump entered
  // at E). Without a competition: 0. Without a home club (+0x10): 0. Without an away club (+0x18):
  // the home club's group (0074d2f0) vf +0x20 (1) when its byte +0x14 is
  // set, else the group's +0x88 +0x70 when its +0x14 is set, else 007af130
  // (2) of the object at the key 00d0d30c (009824d0). With both: 007af130
  // (1) of that object first when either club's byte +0x24 is 1 (result
  // unused); then the same two choices, each only when both clubs' groups
  // (resp. their +0x88) are the same; else 007af130 (2).
  const KEY_RULES = 0x00d0d30c;
  def(0x007af630, 0, 4, (R, f) => {
    const m = R.m, E = R.sp;
    f = u32(f);
    saveReg(R, u32(E - 4), 'esi');
    const rg = Object.assign({}, R.regs, { esi: f });
    const comp = m.u32(u32(f + 4));
    if (comp !== 0) {
      if (u32(V(R, u32(E - 8), rg, comp, 0x100)) !== 0) {
        return u32(V(R, E, R.regs, m.u32(u32(f + 4)), 0x100));               // the tail jump (esi restored)
      }
    } else return 0;                                                         // 007af638
    const home = m.u32(u32(f + 0x10));
    if (home === 0) return 0;                                                // untested
    const away = m.u32(u32(f + 0x18));
    const keyObj = (sp) => u32(C(R, sp, rg, 0x009824d0, null, m.u8(KEY_RULES)));
    const rules = (sp, k) => u32(C(R, sp, rg, 0x007af130, keyObj(sp), k));
    if (away === 0) {                                                        // untested from here to the return
      const S = u32(E - 8);
      const grp = () => u32(C(R, S, rg, 0x0074d2f0, m.u32(u32(f + 0x10))));
      const vf20 = () => u32(V(R, u32(S - 4), rg, grp(), 0x20, 1));
      let take = false;
      if (grp() !== 0 && vf20() !== 0 && m.u8(u32(vf20() + 0x14)) !== 0) take = true;
      else if (m.u32(u32(grp() + 0x88)) !== 0 && m.u32(u32(m.u32(u32(grp() + 0x88)) + 0x70)) !== 0
        && m.u8(u32(m.u32(u32(m.u32(u32(grp() + 0x88)) + 0x70)) + 0x14)) !== 0) take = true;
      if (take) return vf20();
      return rules(u32(E - 0xc), 2);
    }
    if (m.u8(u32(home + 0x24)) === 1 || m.u8(u32(away + 0x24)) === 1) rules(u32(E - 0xc), 1);
    saveReg(R, u32(E - 8), 'edi');
    const S = u32(E - 0xc);
    const grpOf = (k, edi) => u32(C(R, S, Object.assign({}, rg, { edi }), 0x0074d2f0, m.u32(u32(f + k))));
    const h = grpOf(0x10, R.regs ? R.regs.edi : undefined);
    const a2 = grpOf(0x18, h);
    let edi = h;
    if (h === a2) {
      const vf20 = () => u32(V(R, u32(S - 4), Object.assign({}, rg, { edi }), grpOf(0x10, edi), 0x20, 1));
      if (vf20() !== 0 && m.u8(u32(vf20() + 0x14)) !== 0) return vf20();
    }
    edi = m.u32(u32(grpOf(0x10, edi) + 0x88));
    if (edi === m.u32(u32(grpOf(0x18, edi) + 0x88))) {
      const r70 = () => m.u32(u32(m.u32(u32(grpOf(0x10, edi) + 0x88)) + 0x70));
      if (r70() !== 0 && m.u8(u32(r70() + 0x14)) !== 0) return r70();
    }
    return u32(C(R, u32(S - 4), Object.assign({}, rg, { edi }), 0x007af130,
      u32(C(R, u32(S - 4), Object.assign({}, rg, { edi }), 0x009824d0, null, m.u8(KEY_RULES))), 2));
  });

  // ---- 007d71c0 (replaces W2-MD1's registration) ---------------------------
  // W2-MD1 (game-day-md1.js) ported 007d71c0 without the branch taken when
  // both comp and b are set (it throws there). This file loads after MD1's
  // and registers the whole function again (Object.assign in game-load.js:
  // the later one wins); MD1's file is unchanged. The part both share is
  // MD1's, line for line. The new branch (007d7242): when club a's and club
  // b's +0x1c objects both answer their vf +0x18 (al), the first period is
  // the byte +0x2c of 007af630's rules object for the local FIXTURE at
  // E-0xd4 (its +4, +0x10, +0x18 are comp, a, b); otherwise the byte at
  // 00d25c34. 0xff: none (0). The period count stays 0, so only that
  // period is looked up per day.
  const TEB = 0x0efe0000;
  function seh(R, E, handler) {
    const m = R.m;
    m.w32(u32(E - 4), 0xffffffff);
    m.w32(u32(E - 8), handler);
    if (!m.segments.some(g => g.base === TEB)) return () => {};
    m.w32(u32(E - 0xc), m.u32(TEB));
    m.w32(TEB, u32(E - 0xc));
    return () => m.w32(TEB, m.u32(u32(E - 0xc)));
  }
  def(0x007d71c0, 6, 4, B.keepRegs((R, t, from, to, a, b, comp, flag) => {
    const m = R.m;
    const E = R.sp;
    const done = seh(R, E, 0x00a7b456);
    saveReg(R, u32(E - 0xfc), 'ebx');
    saveReg(R, u32(E - 0x100), 'esi');
    const g = R.regs = Object.assign({}, R.regs, { esi: u32(t) });
    at(R, u32(E - 0x104), 0x007b24f0, u32(E - 0xd4));
    g.ebx = u32(b);
    m.w32(u32(E - 0xe4), t);
    m.w32(u32(E - 4), 0);
    const D = u32(E - 0xf0);
    m.w16(u32(D + 6), 0x76c);
    m.w16(u32(D + 4), 0);
    m.w32(D, 0x00add61c);
    m.w8(u32(D + 8), 0);
    m.w8(u32(E - 4), 1);
    m.w8(u32(E - 0xf5), 0);
    m.w32(u32(E - 0xc4), a);
    m.w32(u32(E - 0xbc), b);
    m.w32(u32(E - 0xd0), comp);
    const fin = v => { done(); return u32(v); };
    if (u32(comp) !== 0 && u32(b) !== 0) {
      // 007d7242: esi = this, ebx = b
      const rg = Object.assign({}, R.regs, { esi: u32(t), ebx: u32(b) });
      const S = u32(E - 0x104);
      let al;
      if ((V(R, S, rg, m.u32(u32(u32(a) + 0x1c)), 0x18) & 0xff) !== 0
        && (V(R, S, rg, m.u32(u32(m.u32(u32(E - 0xbc)) + 0x1c)), 0x18) & 0xff) !== 0) {
        al = m.u8(u32(u32(C(R, S, rg, 0x007af630, u32(E - 0xd4))) + 0x2c));
      } else {
        al = m.u8(0x00d25c34);                                               // untested
      }
      m.w8(u32(E - 0xf4), al);
      if (al === 0xff) return fin(0);                                        // untested
    } else {
      const n = at(R, u32(E - 0x114), 0x007d6480, t, u32(E - 0x70), a, 0, 0) & 0xff;
      m.w8(u32(E - 0xf5), n);
      if (n === 0) return fin(0);                                            // untested
      m.w8(u32(E - 0xf4), m.u8(u32(E - 0x70)));
    }
    at(R, u32(E - 0x108), 0x009957d0, D, from);
    saveReg(R, u32(E - 0x104), 'ebp');
    saveReg(R, u32(E - 0x108), 'edi');
    g.esi = u32(to);
    for (;;) {
      const y = m.u16(u32(D + 6)), d = i16(m.u16(u32(D + 4)));
      const ty = m.u16(u32(to + 6));
      if (y > ty || (y === ty && d > i16(m.u16(u32(to + 4))))) return fin(0);
      m.w8(u32(E - 0xf6), 0);
      for (;;) {
        const l = g.edi = u32(at(R, u32(E - 0x114), 0x007d7150, m.u32(u32(E - 0xe4)), D, m.u32(u32(E - 0xf4))));
        if (l !== 0) {
          for (let k = 0; i16(k) < i16(m.u16(u32(l + 8))); k = (k + 1) & 0xffff) {
            m.w32(u32(E - 0x110), 0x007d7319);
            g.ebp = k;
            const f = g.esi = u32(vat(R, u32(E - 0x110), l, 0x24, k));
            if ((flag & 0xff) !== 0 && (vat(R, u32(E - 0x10c), f, 0) & 0xff) !== 0) continue;  // untested
            if (u32(comp) !== 0 && m.u32(u32(f + 4)) !== u32(comp)) continue;
            const home = m.u32(u32(f + 0x10)), away = m.u32(u32(f + 0x18));
            if (home === u32(a) && (u32(b) === 0 || away === u32(b))) return fin(f);
            if (away === u32(a) && (u32(b) === 0 || home === u32(b))) return fin(f);
          }
        }
        const cnt = (m.u8(u32(E - 0xf5)) << 24) >> 24;
        const i = (m.u8(u32(E - 0xf6)) << 24) >> 24;
        if (cnt === 0 || i >= cnt) break;
        m.w8(u32(E - 0xf4), m.u8(u32(E - 0x70 + i)));
        m.w8(u32(E - 0xf6), i + 1);
      }
      const r = u32(at(R, u32(E - 0x114), 0x00995c20, D, u32(E - 0xe0), 1));
      m.w16(u32(D + 6), m.u16(u32(r + 6)));
      m.w16(u32(D + 4), m.u16(u32(r + 4)));
      m.w8(u32(D + 8), m.u8(u32(r + 8)));
      m.w32(u32(E - 0xe0), 0x00ab53bc);
      g.esi = u32(to);
    }
  }));

  // ---- small world getters --------------------------------------------------
  // 007559a0 (thiscall on a club): when the signed byte +0x60 is above 0,
  // the +0x30 of the list +0x58's element 0 (its vf +0x24 (0)), 0 when that
  // is 0; else 0. esi saved at E-4 (and 0 there).
  def(0x007559a0, 0, 4, (R, c) => {
    const m = R.m, E = R.sp;
    saveReg(R, u32(E - 4), 'esi');
    if (m.i8(u32(c + 0x60)) <= 0) return 0;                                  // untested
    const e = u32(V(R, u32(E - 0xc), Object.assign({}, R.regs, { esi: 0 }), u32(c + 0x58), 0x24, 0));
    return e === 0 ? 0 : m.u32(u32(e + 0x30));
  });

  // ---- PERSON names (00723fa0 and what it calls) -----------------------------
  // msvcr71 strstr (import 00ab5208): the first place the narrow text at
  // `needle` occurs in the one at `hay`, 0 when none. In the oracle the
  // import is a Python stand-in whose reads the read check does not see,
  // so both texts are read through GameMem.read (as sprintfD in
  // game-rules-comps.js).
  function strstr(R, hay, needle) {
    const m = R.m;
    const b = a => m.read(u32(a), 1)[0];
    const n = [];
    for (let p = u32(needle), c; (c = b(p)); p = u32(p + 1)) n.push(c);
    for (let p = u32(hay); ; p = u32(p + 1)) {
      let k = 0;
      while (k < n.length && b(u32(p + k)) === n[k]) k++;
      if (k === n.length) return p;
      if (b(p) === 0) return 0;
    }
  }
  // msvcr71 swprintf (import 00ab514c) for literal units and %d (as
  // swprintfD in game-rules-comps.js; the format read through GameMem.read)
  function swprintfD(R, buf, fmt, ...args) {
    const m = R.m;
    const out = [];
    let k = 0;
    const unit = a => { const b = m.read(u32(a), 2); return b[0] | (b[1] << 8); };
    for (let p = u32(fmt), c; (c = unit(p)); p = u32(p + 2)) {
      if (c !== 0x25) { out.push(c); continue; }
      const d = unit(u32(p + 2));
      if (d !== 0x64) throw new Error('swprintf: conversion %' + String.fromCharCode(d) + ' not modelled');
      for (const ch of String(args[k++] | 0)) out.push(ch.charCodeAt(0));
      p = u32(p + 2);
    }
    out.forEach((x, i) => m.w16(u32(buf + 2 * i), x));
    m.w16(u32(buf + 2 * out.length), 0);
    return out.length;
  }

  // 00979600 (text; i16 n, value, extra; ret 0xc): the key built from the
  // wide format at 00c45bfc and n (swprintf into the frame buffer E-0x64),
  // then 00978b90 (value, 3, key, extra) on this. esi saved at E-0x68; the
  // swprintf pushes (n, the format, the buffer) left at E-0x6c .. E-0x74.
  def(0x00979600, 3, 4, (R, t, n, v, x) => {
    const m = R.m, E = R.sp, buf = u32(E - 0x64);
    saveReg(R, u32(E - 0x68), 'esi');
    m.w32(u32(E - 0x6c), u32(i16(n)));
    m.w32(u32(E - 0x70), 0x00c45bfc);
    m.w32(u32(E - 0x74), buf);
    swprintfD(R, buf, 0x00c45bfc, i16(n));
    return at(R, u32(E - 0x7c), 0x00978b90, t, v, 3, buf, x);
  });

  // 0075bfa0 (thiscall): al = 1 when the object's vf +8 gives 0x6e, 0x6f,
  // 0x7c or 0x91 (asked again for each), else 0. esi saved at E-4.
  def(0x0075bfa0, 0, 1, (R, o) => {
    const E = R.sp;
    saveReg(R, u32(E - 4), 'esi');
    const rg = Object.assign({}, R.regs, { esi: u32(o) });
    let v = 0;
    for (const k of [0x6e, 0x6f, 0x7c, 0x91]) {
      v = u32(V(R, u32(E - 8), rg, o, 8));
      if (v === k) return lo(v, 1);
    }
    return lo(v, 0);
  });

  // 0048f860 (no this): 0 when bit 0 of 00d4be08 is set or the object at
  // 00d4be04 is 0, else a tail jump to 006c5d00 on that object
  def(0x0048f860, 0, 4, (R) => {
    const m = R.m;
    if ((m.u8(0x00d4be08) & 1) !== 0) return 0;
    const o = m.u32(0x00d4be04);
    if (o === 0) return 0;
    return u32(R.call(0x006c5d00, o));                                       // untested
  });
  // 006c5d00 (thiscall; untested): the element +0 of the list at 00d54efc:
  // -1: 0; below its +0x14: the list +0xc's vf +0x24 (index), entered with
  // the index pushed; else, below the +0 list's +8: the same on the +0
  // list; else 0
  def(0x006c5d00, 0, 4, (R, o) => {
    const m = R.m, E = R.sp;
    const i = m.u32(u32(o));
    if ((i | 0) === -1) return 0;
    const g = m.u32(0x00d54efc);
    if ((i | 0) < (m.u32(u32(g + 0x14)) | 0)) return u32(vat(R, u32(E - 4), u32(g + 0xc), 0x24, i));
    const l = m.u32(g);
    if ((i | 0) < (m.u32(u32(l + 8)) | 0)) return u32(vat(R, u32(E - 4), l, 0x24, i));
    return 0;
  });

  // 00796c70 (thiscall on a name object; out STRING; ret 4): out takes the
  // name's first unit (a local STRING, 0097ac30 / 0097bb50 / 0097ac50 /
  // 0097acb0; empty for an empty name). Frame: the SEH record (handler
  // 00a77a21, state E-4), the result flag E-0x1c (0, then 1), the local
  // at E-0x18, esi saved at E-0x20. eax = out.
  def(0x00796c70, 1, 4, (R, nm, out) => {
    const m = R.m, E = R.sp;
    const done = seh(R, E, 0x00a77a21);
    saveReg(R, u32(E - 0x20), 'esi');
    const L = u32(E - 0x18);
    m.w32(u32(E - 0x1c), 0);
    const rg = Object.assign({}, R.regs, { esi: u32(nm) });
    C(R, u32(E - 0x24), rg, 0x0097ac30, L);
    m.w32(u32(E - 4), 1);
    const node = m.u32(u32(nm + 0x10));
    if (m.u16(u32(node + 4)) !== 0) C(R, u32(E - 0x28), rg, 0x0097bb50, L, m.u16(m.u32(u32(node + 8))));
    const ro = Object.assign({}, rg, { esi: u32(out) });
    C(R, u32(E - 0x28), ro, 0x0097ac50, u32(out), L);
    m.w32(u32(E - 0x1c), 1);
    m.w8(u32(E - 4), 0);
    C(R, u32(E - 0x24), ro, 0x0097acb0, L);
    done();
    return u32(out);
  });

  // 00606b40 (thiscall; PERSON_NAME's destructor; untested): its STRING +0xc
  // dropped (0097acb0), the vftable 00ab53dc. Frame: the SEH record
  // (handler 00a66e68), this at E-0x10, esi saved at E-0x14.
  def(0x00606b40, 0, 4, (R, t) => {
    const m = R.m, E = R.sp;
    const done = seh(R, E, 0x00a66e68);
    saveReg(R, u32(E - 0x14), 'esi');
    m.w32(u32(E - 0x10), u32(t));
    m.w32(u32(E - 4), 0);
    const r = C(R, u32(E - 0x18), Object.assign({}, R.regs, { esi: u32(t) }), 0x0097acb0, u32(t + 0xc));
    m.w32(u32(t), 0x00ab53dc);
    done();
    return u32(r);
  });

  // the name parts of a person: 00726480 / 007264a0 / 007264c0 (thiscall on
  // the virtual base; ret 4): the dword at -0xac / -0xa8 / -0xa4 (first
  // name, surname, common name)
  def(0x00726480, 1, 4, (R, b) => R.m.u32(u32(b - 0xac)));
  def(0x007264a0, 1, 4, (R, b) => R.m.u32(u32(b - 0xa8)));
  def(0x007264c0, 1, 4, (R, b) => R.m.u32(u32(b - 0xa4)));
  // OFFICIAL's thunks 007981b0 / c0 / d0: this minus its offset (-4) minus
  // 0x18, a tail jump to the three above
  for (const [a, to] of [[0x007981b0, 0x00726480], [0x007981c0, 0x007264a0], [0x007981d0, 0x007264c0]]) {
    def(a, 1, 4, (R, c, x) => R.call(to, u32(c - R.m.u32(u32(c - 4)) - 0x18), x));
  }
  // VIRTUAL_PLAYER's thunks 00402420 / 30 / 40: this minus its offset (-4),
  // a tail jump to 0072a320 / 40 / 60: this - 0x1c, 006de350 on it (entered
  // at E-4), the virtual base of the result (its +4 table's +4), the
  // argument slot (E+4) set to 0, a tail jump to the base's vf +0x30 /
  // +0x34 / +0x38 with argument 0
  for (const [a, slot] of [[0x0072a320, 0x30], [0x0072a340, 0x34], [0x0072a360, 0x38]]) {
    def(a, 1, 4, (R, c) => {
      const m = R.m, E = R.sp;
      const o = u32(at(R, u32(E - 4), 0x006de350, u32(c - 0x1c)));
      const vb = u32(o + 4 + m.u32(u32(m.u32(u32(o + 4)) + 4)));
      m.w32(u32(E + 4), 0);
      return u32(vat(R, E, vb, slot, 0));
    });
  }
  for (const [a, to] of [[0x00402420, 0x0072a320], [0x00402430, 0x0072a340], [0x00402440, 0x0072a360]]) {
    def(a, 1, 4, (R, c, x) => R.call(to, u32(c - R.m.u32(u32(c - 4))), x));
  }

  // 00723fa0 (PERSON vf 0 through the +0xc base; out STRING, format text;
  // ret 8): the person's name into out by the options in the format text
  // (strstr for the option words at 00d1f818, 00d1f868, 00d1f84c, 00d1f858,
  // 00d1f860, 00d1f838, 00d1f82c, 00d1f870, tested in that order). The
  // parts are the person's vf +0x30 / +0x34 / +0x38 (first name, surname,
  // common name; argument the local PERSON_NAME L), a part "set" when it
  // is not 0 and its text (+0x10) has a length (+4). A part is used by
  // 0097ab00 (out, part + 0xc); two parts by a two-slot template
  // (0097cef0 with 00c0ba1c, 00c0ba04 or 00c0b9ec, then 00979600 (1, ...)
  // and (2, ...)). With the "flag" (bl: unless 00d54f74 is set and
  // 00d54fb0 is not, both the first and surname objects' +0x18 answer
  // 0075bfa0) some options call this's vf 0 again with the option at
  // 00d1f838 and return its al. At the end (unless that): when 0048f860
  // gives an object and the format has no 00d1f878, the person's vf +0x3c
  // (that object's +8, out). al = 0.
  // Frame: the SEH record (handler 00a732f0, state E-4), L at E-0x2c (its
  // STRING at E-0x20), a local STRING at E-0x38, ebx, ebp, esi, edi saved
  // at E-0x3c .. E-0x48 (body esp S = E-0x48).
  def(0x00723fa0, 2, 1, (R, th, out, fmt) => {
    const m = R.m, E = R.sp, S = u32(E - 0x48);
    th = u32(th); out = u32(out); fmt = u32(fmt);
    const done = seh(R, E, 0x00a732f0);
    saveReg(R, u32(E - 0x3c), 'ebx');
    saveReg(R, u32(E - 0x40), 'ebp');
    saveReg(R, u32(E - 0x44), 'esi');
    saveReg(R, u32(E - 0x48), 'edi');
    const L = u32(E - 0x2c), T = u32(E - 0x38);
    const ebx0 = R.regs ? R.regs.ebx : undefined;
    const rg0 = Object.assign({}, R.regs, { ebp: th });
    C(R, u32(S - 4), rg0, 0x00606830, L);
    m.w32(u32(E - 4), 0);
    const pe = u32(th - 0xc);
    let bl = 0;
    const regs = (esi) => Object.assign({}, rg0, {
      esi, edi: R.regs ? R.regs.edi : undefined,
      ebx: ebx0 === undefined || ebx0 === null ? undefined : lo(ebx0, bl) });
    {
      const rg = regs(pe);
      const v = (slot) => u32(V(R, u32(S - 8), rg, pe, slot, 0));
      const q = (slot) => (C(R, u32(S - 4), rg, 0x0075bfa0, m.u32(u32(v(slot) + 0x18))) & 0xff) !== 0;
      if ((m.u8(0x00d54f74) === 0 || m.u8(0x00d54fb0) !== 0)
        && v(0x30) !== 0 && v(0x34) !== 0
        && m.u32(u32(v(0x30) + 0x18)) !== 0 && q(0x30)
        && m.u32(u32(v(0x34) + 0x18)) !== 0 && q(0x34)) bl = 1;
    }
    // from here edi = out, esi = the person (after each option's test)
    const found = (needle) => strstr(R, fmt, needle) !== 0;
    const rg = () => Object.assign({}, regs(pe), { edi: out });
    const nm = (slot) => u32(V(R, u32(S - 8), rg(), pe, slot, L));
    const set = (slot) => nm(slot) !== 0 && m.u16(u32(m.u32(u32(nm(slot) + 0x10)) + 4)) !== 0;
    const use = (r) => { C(R, u32(S - 8), rg(), 0x0097ab00, out, u32(r + 0xc)); return 'tail'; };
    // A(slot): use the part when it is set
    const A = (slot) => (set(slot) ? use(nm(slot)) : null);
    const both = () => set(0x30) && set(0x34);
    const two = (tpl, s1, s2) => {
      C(R, u32(S - 8), rg(), 0x0097cef0, out, tpl);
      C(R, u32(S - 0x10), rg(), 0x00979600, out, 1, u32(nm(s1) + 0xc), 0x00eeefe4);
      C(R, u32(S - 0x10), rg(), 0x00979600, out, 2, u32(nm(s2) + 0xc), 0x00eeefe4);
      return 'tail';
    };
    const L7247ed = () => A(0x34) || L724821();
    const L724821 = () => (set(0x30) ? use(nm(0x30)) : 'tail');
    const alt = () => {                                                      // untested
      const r = V(R, u32(S - 0xc), rg(), th, 0, out, 0x00d1f838);
      m.w32(u32(E - 4), 0xffffffff);
      const d = C(R, u32(S - 4), rg(), 0x00606b40, L);
      done();
      return lo(u32(d), r);
    };
    let how;
    if (found(0x00d1f818)) {
      if (bl) return alt();
      how = A(0x38);
      if (!how) {
        if (both()) {
          // 00724140: the first name's initial (00796c70 into T), then the
          // template 00c0ba1c with the surname and T
          const a = u32(V(R, u32(S - 0xc), rg(), pe, 0x30, L));
          m.w32(u32(S - 4), T);
          C(R, u32(S - 8), rg(), 0x00796c70, a, T);
          m.w8(u32(E - 4), 1);
          C(R, u32(S - 8), rg(), 0x0097cef0, out, 0x00c0ba1c);
          C(R, u32(S - 0x10), rg(), 0x00979600, out, 1, u32(nm(0x34) + 0xc), 0x00eeefe4);
          C(R, u32(S - 0x10), rg(), 0x00979600, out, 2, T, 0x00eeefe4);
          m.w8(u32(E - 4), 0);
          C(R, u32(S - 4), rg(), 0x0097acb0, T);
          how = 'tail';
        } else how = L7247ed();
      }
    } else if (found(0x00d1f868)) {
      if (bl) return alt();
      if (both()) how = two(0x00c0ba04, 0x30, 0x34);
      else how = A(0x34) || (set(0x30) ? use(nm(0x30)) : null) || A(0x38) || 'tail';
    } else if (found(0x00d1f84c)) {
      how = A(0x38) || (both() ? two(0x00c0b9ec, 0x30, 0x34) : L7247ed());
    } else if (found(0x00d1f858) || found(0x00d1f860)) {
      if (bl) return alt();
      how = A(0x38) || L7247ed();
    } else if (found(0x00d1f838)) {
      how = A(0x38) || (both() ? two(0x00c0ba04, 0x34, 0x30) : L7247ed());
    } else if (found(0x00d1f82c)) {
      if (bl) return alt();
      how = A(0x38) || (both() ? two(0x00c0ba1c, 0x34, 0x30) : L7247ed());
    } else if (found(0x00d1f870)) {
      how = A(0x38) || L724821();
    } else {
      if (bl) return alt();
      how = A(0x38);
      if (!how && both()) {
        // 007246c0: the first name, then the text at 00ae2d84 (a local
        // STRING T from 0097cd70, appended by 0097bb70, dropped), then the
        // surname's text appended
        C(R, u32(S - 8), rg(), 0x0097ab00, out, u32(nm(0x30) + 0xc));
        const t = u32(C(R, u32(S - 8), rg(), 0x0097cd70, T, 0x00ae2d84));
        m.w8(u32(E - 4), 2);
        C(R, u32(S - 8), rg(), 0x0097bb70, out, t === 0 ? 0 : u32(t + 4));
        m.w8(u32(E - 4), 0);
        C(R, u32(S - 4), rg(), 0x0097acb0, T);
        const b = u32(nm(0x34) + 0xc);
        C(R, u32(S - 8), rg(), 0x0097bb70, out, b === 0 ? 0 : u32(b + 4));
        how = 'tail';
      }
      if (!how) how = A(0x34) || (set(0x30) ? use(nm(0x30)) : null);
      if (!how) { C(R, u32(S - 8), rg(), 0x0097cef0, out, 0x00ab6849); how = 'tail'; }
    }
    // 0072485e
    if (u32(C(R, u32(S - 4), rg(), 0x0048f860, null)) !== 0
      && strstr(R, fmt, 0x00d1f878) === 0) {                                 // untested
      const o = u32(C(R, u32(S - 4), rg(), 0x0048f860, null));
      V(R, u32(S - 0xc), rg(), pe, 0x3c, m.u32(u32(o + 8)), out);
    }
    m.w32(u32(E - 4), 3);
    const d = C(R, u32(S - 4), rg(), 0x0097acb0, u32(E - 0x20));
    done();
    return lo(u32(d), 0);
  });

  // ---- PERSON / OFFICIAL / VIRTUAL_PLAYER getters and thunks ---------------
  // a thunk: this minus its offset (the dword at this - 4) minus k, then a
  // tail jump to `to` with the same stack
  function offThunk(a, args, ret, k, to) {
    def(a, args, ret, (R, c, ...x) => R.call(to, u32(c - R.m.u32(u32(c - 4)) - k), ...x));
  }
  // a virtual-base thunk (0072a3d0 ...): this - 0x1c, 006de350 on it
  // (entered at E-4), the virtual base of the result (its +4 table's +4),
  // a tail jump to the base's vf `slot` with the same stack
  function vbThunk(a, args, ret, slot) {
    def(a, args, ret, (R, c, ...x) => {
      const m = R.m, E = R.sp;
      const o = u32(at(R, u32(E - 4), 0x006de350, u32(c - 0x1c)));
      const vb = u32(o + 4 + m.u32(u32(m.u32(u32(o + 4)) + 4)));
      return vat(R, E, vb, slot, ...x);
    });
  }
  // PERSON vf7 00401440: al = 5 (ret 8)
  def(0x00401440, 2, 1, () => 5);
  // 00726610: the byte at -0x90
  def(0x00726610, 0, 1, (R, b) => R.m.u8(u32(b - 0x90)));
  // 0075f3a0 .. 0075f3f0: the signed byte +0xd .. +0x12 of the object at
  // -0x38, 0 without one (0075f3d0 is W2-MD3's, game-day-md3.js)
  for (let i = 0; i < 6; i++) {
    if (i === 3) continue;
    const a = 0x0075f3a0 + 0x10 * i, off = 0xd + i;
    def(a, 0, 4, (R, b) => {
      const o = R.m.u32(u32(b - 0x38));
      return o === 0 ? 0 : u32(R.m.i8(u32(o + off)));
    });
  }
  // 0079aa40 (thiscall on a list; byte key; ret 4): the first element
  // (vf +0x1c (i)) whose first byte is the key, over the signed count
  // byte +8; 0 when none. ecx, ebx, esi pushed (E-4, E-8, E-0xc); the
  // index is kept in the low byte of the pushed ecx slot, and that whole
  // dword is the vf's argument.
  def(0x0079aa40, 1, 4, (R, l, key) => {
    const m = R.m, E = R.sp;
    l = u32(l);
    m.w32(u32(E - 4), l);
    saveReg(R, u32(E - 8), 'ebx');
    saveReg(R, u32(E - 0xc), 'esi');
    const ebx0 = R.regs ? R.regs.ebx : undefined;
    let bl = 0;
    m.w8(u32(E - 4), 0);
    if (m.i8(u32(l + 8)) <= 0) return 0;                                     // untested
    for (;;) {
      const arg = m.u32(u32(E - 4));
      const rg = Object.assign({}, R.regs, { esi: l, ebx: ebx0 === undefined || ebx0 === null ? undefined : lo(ebx0, bl) });
      const e = u32(V(R, u32(E - 0x14), rg, l, 0x1c, arg));
      if (m.u8(e) === (key & 0xff)) return e;
      bl = (bl + 1) & 0xff;
      m.w8(u32(E - 4), bl);
      if (!(i8(bl) < m.i8(u32(l + 8)))) return 0;
    }
  });
  // 0075f0d0: the +4 of the element with key 8 (0079aa40, entered at E-8)
  // of the list at -0x34; 0 without the list or the element
  def(0x0075f0d0, 0, 4, (R, b) => {
    const m = R.m;
    const l = m.u32(u32(b - 0x34));
    if (l === 0) return 0;                                                   // untested
    const e = u32(at(R, u32(R.sp - 8), 0x0079aa40, l, 8));
    return e === 0 ? 0 : m.u32(u32(e + 4));
  });
  // 0075f8d0 (ret 4): the list at -0x34's vf +0x1c (a tail jump), 0
  // without the list
  def(0x0075f8d0, 1, 4, (R, b, x) => {
    const l = R.m.u32(u32(b - 0x34));
    if (l === 0) return 0;                                                   // untested
    return vat(R, R.sp, l, 0x1c, x);
  });
  // OFFICIAL's thunks (this - offset - 0x18)
  for (const [a, args, ret, to] of [
    [0x00798190, 1, 4, 0x0075ee40], [0x00798270, 0, 4, 0x0075f0d0], [0x00798280, 0, 1, 0x00726610],
    [0x00798350, 0, 1, 0x0075f8f0], [0x00798550, 0, 4, 0x0075f3a0], [0x00798560, 0, 4, 0x0075f3b0],
    [0x00798570, 0, 4, 0x0075f3c0], [0x00798580, 0, 4, 0x0075f3d0], [0x00798590, 0, 4, 0x0075f3e0],
    [0x007985a0, 0, 4, 0x0075f3f0]]) offThunk(a, args, ret, 0x18, to);
  // VIRTUAL_PLAYER's thunks (this - offset) to the virtual-base thunks
  for (const [a, vb, slot] of [
    [0x00402460, 0x0072a3d0, 0x60], [0x00402470, 0x0072a3f0, 0x64], [0x00402480, 0x0072a4a0, 0x68],
    [0x00402530, 0x0072a5a0, 0x164], [0x00402550, 0x0072a5e0, 0x16c], [0x00402560, 0x0072a600, 0x170],
    [0x00402570, 0x0072a620, 0x174], [0x00402580, 0x0072a640, 0x178], [0x00402590, 0x0072a660, 0x17c]]) {
    vbThunk(vb, 0, 4, slot);
    offThunk(a, 0, 4, 0, vb);
  }

  // ---- TEAM_BASE names (0074de80) -------------------------------------------
  // a branch save 222's day does not take: stops here (Unported with the
  // branch address)
  const Rt = node ? require('./game-rt.js') : root.CMGameRt;
  const notTaken = (fn, a) => new Rt.Unported(fn + ': branch not ported (0x' + a.toString(16).padStart(8, '0') + ')');

  // 0074d810 (thiscall on the TEAM_BASE; out STRING; ret 4): the team's
  // club group (+0x1c, or its +0x9c when the byte +0x24 is 0); when that
  // group's vf +8 gives 0x31c, the words of out for the side are
  // shortened (shortForms in game-day-sm1.js). Frame: the SEH record
  // (handler 00a76158), 0x18 bytes of locals (the vf entered at E-0x28).
  // eax: the vf's value (the +0x1c when there is no group; untested).
  def(0x0074d810, 1, 4, (R, c, out) => {
    const m = R.m, E = R.sp;
    const done = seh(R, E, 0x00a76158);
    const dl = m.u8(u32(c + 0x24));
    let eax = m.u32(u32(c + 0x1c));
    const g = dl !== 0 ? eax : m.u32(u32(eax + 0x9c));
    if (g === 0) { done(); return eax; }                                     // untested
    if (dl === 0) eax = m.u32(u32(eax + 0x9c));
    const v = u32(vat(R, u32(E - 0x28), eax, 8));
    if (v !== 0x31c) { done(); return v; }
    const more = node ? require('./game-day-sm1.js') : root.CMGameDaySm1;
    try { return more.shortForms(R, out); } finally { done(); }
  });

  // 0074de80 (TEAM_BASE vf 0 through the +0xc base; out STRING, format
  // text; ret 8): the team's name into out by the options in the format
  // (strstr for 00d21e04, 00d21e10, 00d21e1c, 00d21e30, 00d21e24,
  // 00d21e50, in that order). Ported: the paths of a club's first team
  // (the byte +0x18 0) for the option 00d21e1c (template 00aeecc4, result
  // the club's byte +0x30) and for none of the options (template 00be6790,
  // result the club's byte +0x20); another kind of team (+0x14, and not the
  // option 00d21e64) has a template of its own, by 00977690: 0097cef0 (out,
  // template), 00979650 (out, 1, the club's +0xc text, -1), 0074d810
  // (this - 0xc, out); al = the club's byte. The other options and kinds
  // stop (Unported with the branch address). ebx (strstr's address from
  // 00ab5208), ebp, esi, edi saved at E-4 .. E-0x10.
  def(0x0074de80, 2, 1, (R, th, out, fmt) => {
    const m = R.m, E = R.sp;
    th = u32(th); out = u32(out); fmt = u32(fmt);
    saveReg(R, u32(E - 4), 'ebx');
    saveReg(R, u32(E - 8), 'ebp');
    saveReg(R, u32(E - 0xc), 'esi');
    saveReg(R, u32(E - 0x10), 'edi');
    const rg = Object.assign({}, R.regs, { ebx: m.u32(0x00ab5208), ebp: th, esi: out, edi: fmt });
    const found = (needle) => strstr(R, fmt, needle) !== 0;
    const tail = (tpl, k, kind, plain) => {
      if (kind) { if (kind !== NONE_) C(R, u32(E - 0x1c), rg, 0x00977690, out, kind, 0); } else
      C(R, u32(E - 0x18), rg, 0x0097cef0, out, tpl);
      const club = m.u32(u32(th + 0x10));
      const v = C(R, u32(E - 0x20), rg, 0x00979650, out, 1, club === 0 ? 0 : u32(club + 0xc), 0xffffffff);
      const r = u32(plain ? v : C(R, u32(E - 0x18), rg, 0x0074d810, u32(th - 0xc), out));
      return lo(r, m.u8(u32(m.u32(u32(th + 0x10)) + k)));
    };
    if (found(0x00d21e04)) throw notTaken('0074de80', 0x0074dea3);
    if (found(0x00d21e10)) throw notTaken('0074de80', 0x0074e090);
    if (found(0x00d21e1c)) {
      const k1 = m.u32(u32(th + 0x14));
      if (m.u8(u32(th + 0x18)) !== 0) {                                     // 0074e53d: a side of its own kind
        if (k1 === 0 || found(0x00d21e64)) return tail(0x00aec644, 0x30);
        return KIND2_SHORT[k1] ? tail(0, 0x30, KIND2_SHORT[k1]) : tail(0x00c11bfc, 0x30);
      }
      if (k1 === 0 || found(0x00d21e64)) return tail(0x00aeecc4, 0x30);
      return k1 === 8 ? tail(0x00c11d88, 0x30) : tail(0, 0x30, KIND_SHORT[k1] || NONE_);
    }
    if (found(0x00d21e30)) return tail(m.u8(u32(th + 0x18)) !== 0 ? 0x00aec644 : 0x00c11aa0, 0x30, 0, true);
    if (found(0x00d21e24)) return tail(m.u8(u32(th + 0x18)) !== 0 ? 0x00aec644 : 0x00c11a8c, 0x30, 0, true);
    if (found(0x00d21e50)) throw notTaken('0074de80', 0x0074e6c6);
    const kind = m.u32(u32(th + 0x14));
    if (m.u8(u32(th + 0x18)) !== 0) {                                       // 0074e937 (without 0074d810)
      if (kind === 0 || found(0x00d21e64)) return tail(0x00af6c20, 0x20, 0, true);
      return tail(0, 0x20, KIND2_FORMS[kind] || NONE_, true);
    }
    if (kind === 0 || found(0x00d21e64)) return tail(0x00be6790, 0x20);
    return kind === 8 ? tail(0x00c118d0, 0x20) : tail(0, 0x20, KIND_FORMS[kind] || NONE_);
  });

  // the forms of the kinds (0074e763 on; only 3 has been seen)
  const NONE_ = -1;
  const KIND_FORMS = { 1: 0x00c11a74, 2: 0x00c11a60, 3: 0x00c11a4c, 4: 0x00c119c8, 5: 0x00c119ac, 6: 0x00c11990, 7: 0x00c11974,
    9: 0x00c11958, 0xa: 0x00c1193c, 0xb: 0x00c11904, 0xc: 0x00c118e8, 0xd: 0x00c11a38, 0xe: 0x00c11a0c, 0xf: 0x00c11e40,
    0x10: 0x00c119f8, 0x11: 0x00c119e4, 0x12: 0x00c11920 };
  // and with the option 00d21e1c (0074e386 on)
  const KIND_SHORT = { 1: 0x00c11be0, 2: 0x00c11ddc, 3: 0x00c11dc8, 4: 0x00c11ddc, 5: 0x00c11dc8, 6: 0x00c11db4, 7: 0x00c11da0,
    9: 0x00c11bc4, 0xa: 0x00c11ba8, 0xb: 0x00c11b70, 0xc: 0x00c11b54, 0xd: 0x00c11db4, 0xe: 0x00c11e54, 0xf: 0x00c11e40,
    0x10: 0x00c11ce4, 0x11: 0x00c11cbc, 0x12: 0x00c11b8c };

  // the same of a team with the byte +0x18 (0074e937, 0074e53d on)
  const KIND2_FORMS = { 3: 0x00c118ac, 9: 0x00c11890, 0xa: 0x00c11874, 0xb: 0x00c1183c, 0xc: 0x00c11820, 0x12: 0x00c11858 };
  const KIND2_SHORT = { 3: 0x00c11c84, 9: 0x00c11b38, 0xa: 0x00c11b1c, 0xb: 0x00c11ae4, 0xc: 0x00c11ac8, 0x12: 0x00c11b00 };

  // 0075b4a0 (a name vf +4; plain ret: the caller's pushed argument stays):
  // the dword at 00d2213c
  def(0x0075b4a0, 0, 4, (R) => R.m.u32(0x00d2213c));

  // 00753c40 (TEAM_CONTAINER vf 0 through the +0xc base; out STRING, option
  // text; ret 8): the club's name text into out (0097ab00) by the option:
  // none or empty: +0x18 (al = +0x24); 00ab6844: +8 (al = +0x14); 00ab657c:
  // +0x18; 00c120f0 with this - 0xc's vf +0x18: +0x70 (al = +0x7c), +0x18
  // when that text is empty; anything else: +0x18. The option 00c12104
  // (with vf +0x18) is not ported (the day never takes it: Unported at
  // 00753d14). The option's length is written over its argument slot
  // (E+8). Frame: the SEH record (handler 00a76310), 0x18 bytes of locals,
  // esi, edi saved at E-0x28, E-0x2c, ebx at E-0x30 for a non-empty option.
  def(0x00753c40, 2, 1, (R, th, out, opt) => {
    const m = R.m, E = R.sp;
    th = u32(th); out = u32(out); opt = u32(opt);
    const done = seh(R, E, 0x00a76310);
    saveReg(R, u32(E - 0x28), 'esi');
    saveReg(R, u32(E - 0x2c), 'edi');
    const rg = Object.assign({}, R.regs, { esi: opt, edi: th });
    const fin = (r, k) => { done(); return lo(u32(r), m.u8(u32(th + k))); };
    let n = 0;
    if (opt !== 0) while (m.u8(u32(opt + n)) !== 0) n++;
    if (opt === 0 || n === 0) {                                              // untested
      return fin(C(R, u32(E - 0x34), rg, 0x0097ab00, out, u32(th + 0x18)), 0x24);
    }
    m.w32(u32(E + 8), n);
    saveReg(R, u32(E - 0x30), 'ebx');
    const rb = Object.assign({}, rg, { ebx: m.u32(0x00ab5208) });
    const copy = (k, r = rb) => C(R, u32(E - 0x38), r, 0x0097ab00, out, u32(th + k));
    if (strstr(R, opt, 0x00ab6844) !== 0) return fin(copy(8), 0x14);
    if (strstr(R, opt, 0x00ab657c) !== 0) return fin(copy(0x18), 0x24);    // untested
    const vf18 = (r) => (V(R, u32(E - 0x34), r, u32(th - 0xc), 0x18) & 0xff) !== 0;
    if (strstr(R, opt, 0x00c12104) !== 0 && vf18(rb)) {                      // without the article before it
      const ro = Object.assign({}, rb, { esi: out }), A = u32(E - 0x24), B = u32(E - 0x18), D = u32(E - 0x40);
      copy(0x70, ro);
      C(R, D, ro, 0x0097cd70, A, 0x00c120fc);
      const same = C(R, D, ro, 0x0097a7e0, C(R, D, ro, 0x0097cb50, out, B, 0, 3), A) & 0xff;
      C(R, D, ro, 0x0097acb0, B);
      C(R, D, ro, 0x0097acb0, A);
      if (same !== 0) m.w32(u32(out + 4), C(R, D, ro, 0x00481400, m.u32(u32(out + 4)), 0, 3));
      if (m.u16(u32(m.u32(u32(out + 4)) + 4)) !== 0) return fin(0, 0x7c);
      return fin(copy(0x18, ro), 0x24);
    }
    if (strstr(R, opt, 0x00c120f0) !== 0 && vf18(rb)) {                    // untested
      const ro = Object.assign({}, rb, { esi: out });
      const r = copy(0x70, ro);
      if (m.u16(u32(m.u32(u32(out + 4)) + 4)) !== 0) return fin(r, 0x7c);
      return fin(copy(0x18, ro), 0x24);
    }
    return fin(copy(0x18), 0x24);                                            // untested
  });

  // 007526a0 (thiscall on a club): al = 0 when its vf +0x1c answers (al),
  // else whether its vf +0x18 answers. esi saved at E-4. eax: the vf's
  // with al replaced; each vf is entered with eax as the original holds it
  // (the vftable for +0x1c, the first vf's result for +0x18), for callees
  // that set only al (R.regs.eax)
  def(0x007526a0, 0, 1, (R, c) => {
    const E = R.sp;
    saveReg(R, u32(E - 4), 'esi');
    const rg = Object.assign({}, R.regs, { esi: u32(c) });
    const a = u32(V(R, u32(E - 8), Object.assign({}, rg, { eax: R.m.u32(u32(c)) }), c, 0x1c));
    if ((a & 0xff) !== 0) return lo(a, 0);
    const b = u32(V(R, u32(E - 8), Object.assign({}, rg, { eax: a }), c, 0x18));
    return lo(b, (b & 0xff) !== 0 ? 1 : 0);
  });

  // ---- competitions: the squad-size question 007b95b0 ----------------------
  // 007555a0 (CLUB_FINANCE vf +0x40): +0x74
  def(0x007555a0, 0, 4, (R, f) => R.m.u32(u32(f + 0x74)));
  // 007b5c20 (ACTUAL_COMP vf +0x90; a, b; ret 8): 0 unless the vf +0x30
  // answers (al); else (b - a) (signed bytes) times 200000, 80000, 30000
  // or 5000 by the i16 +0x60 (from 8000, 6000, 4000, 3000), 0 below 3000.
  // esi saved at E-4.
  def(0x007b5c20, 2, 4, (R, c, a, b) => {
    const m = R.m, E = R.sp;
    saveReg(R, u32(E - 4), 'esi');
    if ((V(R, u32(E - 8), Object.assign({}, R.regs, { esi: u32(c) }), c, 0x30) & 0xff) === 0) return 0;
    const v = i16(m.u16(u32(c + 0x60)));
    const d = i8(b) - i8(a);
    for (const [lim, k] of [[8000, 200000], [6000, 80000], [4000, 30000], [3000, 5000]]) {
      if (v >= lim) return u32(Math.imul(d, k));
    }
    return 0;
  });
  // 007feb70 (EUR_CHAMPIONS_LEAGUE vf +0xcc; stage, record, out byte; ret
  // 0xc): out (when given) = 10; without a record al = 1; else the record
  // filled by the stage (0..9, a table: i16 +0, +4, +8, +9), al = 1; other
  // stages al = 0 (untested: the day passes no record). esi saved at E-4
  // with a record.
  const CL_STAGES = [[1, 0x14, 0, 0], [1, 0x14, 1, 0], [2, 0x12, 1, 0], [4, 0x11, 1, 0], [8, 7, 1, 0],
    [8, 0x6a, 2, 8], [8, 0x6a, 2, 8], [0x10, 0x20, 9, 0], [0xe, 0x1f, 9, 0], [0xa, 0x1e, 9, 0]];
  def(0x007feb70, 3, 1, (R, c, stage, rec, ob) => {
    const m = R.m, E = R.sp;
    if (u32(ob) !== 0) m.w8(u32(ob), 0xa);
    if (u32(rec) === 0) return lo(u32(ob), 1);
    saveReg(R, u32(E - 4), 'esi');                                          // untested from here
    const k = i8(stage);
    if (k < 0 || k > 9) return lo(u32(ob), 0);
    const [w, d, b8, b9] = CL_STAGES[k];
    m.w16(u32(rec), w);
    m.w32(u32(rec + 4), d);
    m.w8(u32(rec + 8), b8);
    m.w8(u32(rec + 9), b9);
    return 1;
  });
  // 0080f030 (CUP_STAGE vf +0x38; club, out, record; ret 0xc): al = 1;
  // out gets the number of rounds from the record's +0x14 to +0x1c (signed
  // bytes, inclusive; counted from the other end when the record's +0x10 is
  // not the club) when the record's +0x44 object's vf +8 is 4 and +0x14 is
  // not negative and not past the other end. edi saved at E-4, esi at E-8
  // when out is given.
  def(0x0080f030, 3, 1, (R, c, club, out, rec) => {
    const m = R.m, E = R.sp;
    saveReg(R, u32(E - 4), 'edi');
    out = u32(out); rec = u32(rec);
    if (out === 0) return 1;                                                 // untested
    saveReg(R, u32(E - 8), 'esi');
    const o = m.u32(u32(rec + 0x44));
    if (o === 0) return 1;
    if (u32(V(R, u32(E - 0xc), Object.assign({}, R.regs, { edi: out, esi: rec }), o, 8)) !== 4) return 1;
    const a = m.i8(u32(rec + 0x14));
    if (a <= -1) return 1;
    const b = m.i8(u32(rec + 0x1c));
    if (m.u32(u32(rec + 0x10)) === u32(club)) {
      if (a > b) return 1;
      m.w32(out, u32(b - a + 1));
      return lo(u32(a), 1);
    }
    if (b > a) return 1;
    m.w32(out, u32(a - b + 1));
    return 1;
  });
  // 007b95b0 (thiscall on a competition; club, out, fixture; ret 0xc):
  // whether the club still has rounds to play in it (al), out (when given)
  // set to 0 first and then by the stage's vf +0x38. 0 for the kinds
  // (+0x8d) 9 and 13, and when the club's entry (0074fa80 (this)) has the
  // same bytes +7 and +8 (from 0 up). With a club group (0074d2e0) and an
  // entry: 1 when (vf +0x90 (+7, w) - vf +0x90 (+8, w)) as a float, over
  // the club finance's vf +0x40 (the group's +0xd0), is above the double at
  // 00ab6eb0, w being what vf +0xcc (0, 0, &w) leaves in the club's
  // argument slot (E+4). Otherwise: 1 without a fixture; else the stage
  // 007b7bc0 (fixture bytes +0x48, +0x49) answers (0 when none) with its
  // vf +0x38 (club, out, fixture). Frame: ecx pushed (E-4, the byte
  // arguments are built in its low byte), esi, ebx, ebp, edi saved.
  def(0x007b95b0, 3, 1, (R, c, club, out, fx) => {
    const m = R.m, E = R.sp;
    c = u32(c); club = u32(club); out = u32(out); fx = u32(fx);
    m.w32(u32(E - 4), c);
    if (out !== 0) m.w32(out, 0);
    saveReg(R, u32(E - 8), 'esi');
    const kind = m.u8(u32(c + 0x8d));
    if (kind === 9 || kind === 0xd) return lo(out, 0);                       // untested
    saveReg(R, u32(E - 0xc), 'ebx');
    saveReg(R, u32(E - 0x10), 'ebp');
    const rg = (o) => Object.assign({}, R.regs, { esi: c, ebp: club }, o || {});
    const ent = u32(C(R, u32(E - 0x18), rg(), 0x0074fa80, club, c));
    if (ent !== 0 && m.i8(u32(ent + 7)) > -1 && m.u8(u32(ent + 7)) === m.u8(u32(ent + 8))) return lo(ent, 0);
    saveReg(R, u32(E - 0x14), 'edi');
    const grp = u32(C(R, u32(E - 0x18), rg({ ebx: ent }), 0x0074d2e0, club));
    if (grp !== 0 && ent !== 0) {
      V(R, u32(E - 0x24), rg({ ebx: ent }), c, 0xcc, 0, 0, u32(E + 4));
      m.w8(u32(E - 4), m.u8(u32(ent + 7)));
      const edi = u32(V(R, u32(E - 0x20), rg({ ebx: ent }), c, 0x90, m.u32(u32(E - 4)), m.u32(u32(E + 4))));
      m.w8(u32(E - 4), m.u8(u32(ent + 8)));
      const ebx = u32(V(R, u32(E - 0x20), rg({ ebx: ent, edi }), c, 0x90, m.u32(u32(E - 4)), m.u32(u32(E + 4))));
      const g2 = u32(C(R, u32(E - 0x18), rg({ ebx, edi }), 0x0074d2e0, club));
      const fin = m.u32(u32(g2 + 0xd0));
      const diff = (edi - ebx) | 0;
      const f = Math.fround(diff);
      const dv = new DataView(new ArrayBuffer(4));
      dv.setFloat32(0, f, true);
      m.w32(u32(E - 4), dv.getUint32(0, true));
      const n = u32(V(R, u32(E - 0x18), rg({ ebx, edi }), fin, 0x40));
      m.w32(u32(E + 4), n);
      const q = f / (n | 0);                                                 // x87, 53-bit precision
      const lim = (() => {
        const d = new DataView(new ArrayBuffer(8));
        d.setUint32(0, m.u32(0x00ab6eb0), true);
        d.setUint32(4, m.u32(0x00ab6eb4), true);
        return d.getFloat64(0, true);
      })();
      if (q > lim) return 1;                                                 // (NaN compares unordered: not above)
    }
    if (fx === 0) return 1;                                                  // untested
    m.w8(u32(E + 4), m.u8(u32(fx + 0x49)));
    m.w8(u32(E + 0xc), m.u8(u32(fx + 0x48)));
    const st = u32(C(R, u32(E - 0x20), rg({ edi: fx }), 0x007b7bc0, c, m.u32(u32(E + 0xc)), m.u32(u32(E + 4))));
    if (st === 0) return 0;
    return u32(V(R, u32(E - 0x24), rg({ edi: fx }), st, 0x38, club, out, fx));
  });

  // ---- 004290d0: a MATCH_TEAM's form from the competition's table ----------
  // (thiscall on the MATCH_TEAM; club, competition, recent; ret 0xc). With
  // the competition's table (vf +0x110 (club)) and the club's row in it
  // (007c3e50 (club, 0)): the four values of 00414590 / 00423240 / 004232e0
  // / 00423290 at +0x41c .. +0x428, the row's bytes +6, +9 at +0x43d,
  // +0x43c; the row of the club's own table (its +0x30, vf +0x1c (1), vf
  // +0x110) when the competition's vf +0x34 answers; the games played (+0xa)
  // at +0x43e; when played: the two per-game rates (+0x70, +0x71 over +0xa,
  // times the double at 00adb7d0, _ftol) at +0x42c / +0x430, pulled towards
  // 150 below 10 games ((r - 150) * n + 1500) / 10; the recent-form byte
  // +0x434 from the last ten (recent set: +0x15 .. +0x19 and +0x1a ..
  // +0x1e) or five (+0x15.. when the byte +0x26 is set, else +0x1a..) results
  // (negative ones skipped, the missing ones counted as 1; the ten halved).
  // Not played: +0x43c = +0x43d. Without table or row: the four values 0,
  // +0x43c / +0x43d -1, +0x43e 0. Then (not played, no table or no row):
  // +0x42c = +0x430 = 150, +0x434 = 10.
  // Frame: 0x50 bytes of locals (the four results at E-0x50, E-0x3c,
  // E-0x28, E-0x14), ebx, ebp, esi, edi saved (body esp S = E-0x60); the
  // competition's argument slot (E+8) is the x87 load temporary.
  def(0x004290d0, 3, 4, (R, t, club, comp, recent) => {
    const m = R.m, E = R.sp, S = u32(E - 0x60);
    t = u32(t); club = u32(club); comp = u32(comp);
    saveReg(R, u32(E - 0x54), 'ebx');
    saveReg(R, u32(E - 0x58), 'ebp');
    saveReg(R, u32(E - 0x5c), 'esi');
    saveReg(R, u32(E - 0x60), 'edi');
    const rg = (o) => Object.assign({}, R.regs, { ebp: comp, esi: t }, o || {});
    const none = () => {
      for (const k of [0x41c, 0x420, 0x424, 0x428]) m.w32(u32(t + k), 0);
      m.w8(u32(t + 0x43c), 0xff);
      m.w8(u32(t + 0x43d), 0xff);
      m.w8(u32(t + 0x43e), 0);
      return defaults();
    };
    const defaults = () => {
      m.w32(u32(t + 0x430), 0x96);
      m.w32(u32(t + 0x42c), 0x96);
      m.w8(u32(t + 0x434), 0xa);
      return 0;
    };
    if (comp === 0) return none();                                           // untested
    const tab = u32(V(R, u32(S - 8), rg({ ebx: club, edi: 0 }), comp, 0x110, club));
    if (tab === 0) return none();
    let row = u32(C(R, u32(S - 0xc), rg({ ebx: club, edi: 0 }), 0x007c3e50, tab, club, 0));   // untested from here
    if (row === 0) return none();
    const r0 = rg({ ebx: club, edi: row });
    const val = (a, loc) => m.u32(u32(C(R, u32(S - 8), r0, a, row, u32(loc))));
    m.w32(u32(t + 0x41c), val(0x00414590, E - 0x50));
    m.w32(u32(t + 0x420), val(0x00423240, E - 0x3c));
    m.w32(u32(t + 0x424), val(0x004232e0, E - 0x28));
    m.w32(u32(t + 0x428), val(0x00423290, E - 0x14));
    m.w8(u32(t + 0x43d), m.u8(u32(row + 6)));
    m.w8(u32(t + 0x43c), m.u8(u32(row + 9)));
    if ((V(R, u32(S - 4), r0, comp, 0x34) & 0xff) !== 0) {
      const own = () => m.u32(u32(club + 0x30));
      if (own() !== 0 && (V(R, u32(S - 8), r0, own(), 0x1c, 1) & 0xff) !== 0) {
        const t2 = u32(V(R, u32(S - 8), r0, own(), 0x110, club));
        if (t2 !== 0) {
          const r2 = u32(C(R, u32(S - 0xc), r0, 0x007c3e50, t2, club, 0));
          if (r2 !== 0) row = r2;
        }
      }
    }
    const n = m.u8(u32(row + 0xa));
    m.w8(u32(t + 0x43e), n);
    if (n === 0) {
      m.w8(u32(t + 0x43c), m.u8(u32(t + 0x43d)));
      return defaults();
    }
    const k100 = f64(m, 0x00adb7d0);
    const rate = (k) => {
      const a = m.i8(u32(row + k)), b = m.i8(u32(row + 0xa));
      m.w32(u32(E + 8), u32(b));
      // _ftol (00a40030): towards zero, the low 32 bits
      return u32(Number(BigInt.asIntN(32, BigInt(Math.trunc((a / b) * k100)))));
    };
    m.w32(u32(t + 0x42c), rate(0x70));
    m.w32(u32(t + 0x430), rate(0x71));
    const g = m.i8(u32(t + 0x43e));
    if (g < 0xa) {
      const pull = (k) => {
        const v = (Math.imul((m.u32(u32(t + k)) | 0) - 0x96, g) + 0x5dc) | 0;
        return u32(Math.trunc(v / 10));
      };
      m.w32(u32(t + 0x42c), pull(0x42c));
      m.w32(u32(t + 0x430), pull(0x430));
    }
    let dl = 0;
    m.w8(u32(t + 0x434), 0);
    const add = (a) => {
      const v = m.i8(u32(a));
      if (v > -1) { m.w8(u32(t + 0x434), m.u8(u32(t + 0x434)) + v); dl++; }
    };
    if ((recent & 0xff) !== 0) {
      for (let i = 0; i < 5; i++) { add(u32(row + 0x15 + i)); add(u32(row + 0x1a + i)); }
      if (dl < 0xa) m.w8(u32(t + 0x434), m.u8(u32(t + 0x434)) + (0xa - dl));
      const v = m.i8(u32(t + 0x434));
      m.w8(u32(t + 0x434), (v - (v < 0 ? -1 : 0)) >> 1);
      return 0;
    }
    const base = m.u8(u32(t + 0x26)) !== 0 ? 0x15 : 0x1a;
    for (let i = 0; i < 5; i++) add(u32(row + base + i));
    if (dl < 5) m.w8(u32(t + 0x434), m.u8(u32(t + 0x434)) + (5 - dl));
    return 0;
  });
  function f64(m, a) {
    const d = new DataView(new ArrayBuffer(8));
    d.setUint32(0, m.u32(u32(a)), true);
    d.setUint32(4, m.u32(u32(a + 4)), true);
    return d.getFloat64(0, true);
  }

  // 00429b50 (MATCH_SERVER_GAME vf +0x60; club, a, out, x; ret 0x10): out
  // = the manager of the club's first staff entry (0074f5b0 (1), its
  // virtual base's 00722090), 0 when none; 1 when there is one and the
  // results object (00d0d311, 009824d0) knows a (00616bd0) with an entry
  // for the manager (006176d0) whose byte +4 is 1, the manager is not
  // 00401a60, and 00616890 (manager, club, a) answers. Else 8 when the
  // club's 0074ecf0 (0) answers, 0 otherwise. Frame: a local at E-4 (ecx's
  // push), ebx, ebp, esi, edi saved.
  def(0x00429b50, 4, 4, (R, _, club, a, out) => {
    const m = R.m, E = R.sp;
    club = u32(club); a = u32(a); out = u32(out);
    saveReg(R, u32(E - 8), 'ebx');
    saveReg(R, u32(E - 0xc), 'ebp');
    saveReg(R, u32(E - 0x10), 'esi');
    saveReg(R, u32(E - 0x14), 'edi');
    m.w32(u32(E - 4), 0);
    const rg = (o) => Object.assign({}, R.regs, { edi: club, esi: out }, o || {});
    C(R, u32(E - 0x1c), rg(), 0x009824d0, null, m.u8(0x00d0d311));
    m.w32(out, 0);
    const done = () => {
      if ((C(R, u32(E - 0x1c), rg(), 0x0074ecf0, club, 0) & 0xff) !== 0) m.w32(u32(E - 4), 8);
      return m.u32(u32(E - 4));
    };
    if (u32(C(R, u32(E - 0x1c), rg(), 0x0074f5b0, club, 1)) === 0) return done();   // untested
    const e = u32(C(R, u32(E - 0x1c), rg(), 0x0074f5b0, club, 1));
    const vb = u32(e + 4 + m.u32(u32(m.u32(u32(e + 4)) + 4)));
    const mg = u32(C(R, u32(E - 0x18), rg(), 0x00722090, vb));
    m.w32(out, mg);
    if (mg === 0) return done();
    const ebx = u32(C(R, u32(E - 0x1c), rg(), 0x009824d0, null, m.u8(0x00d0d311)));   // untested from here
    const r = rg({ ebx, ebp: a });
    const k = u32(C(R, u32(E - 0x1c), r, 0x00616bd0, ebx, a));
    if (k === 0) return done();
    const en = u32(C(R, u32(E - 0x1c), r, 0x006176d0, k, m.u32(out)));
    if (en === 0 || m.u8(u32(en + 4)) !== 1) return done();
    const man = m.u32(out);
    const r2 = rg({ ebx, ebp: a, esi: man });
    if ((C(R, u32(E - 0x18), r2, 0x00401a60, man) & 0xff) !== 0) return done();
    if ((C(R, u32(E - 0x24), r2, 0x00616890, ebx, man, club, a) & 0xff) === 0) return done();
    return 1;
  });

  // the +0xcc-based thunks 0076d840 / 50 / 60: this minus its offset plus
  // 0xcc, a tail jump to 00726480 / 007264a0 / 007264c0
  for (const [a, to] of [[0x0076d840, 0x00726480], [0x0076d850, 0x007264a0], [0x0076d860, 0x007264c0]]) {
    offThunk(a, 1, 4, -0xcc, to);
  }

  // 0074f6c0 (thiscall on a club's staff group): the first entry of the
  // list +0x6c (count byte +0x74) whose person (its virtual base's vf
  // +0x9c, or +0x88 when the byte +0x24 is set) passes 00722600, through
  // the chain 0074f520; 0 when none. ecx, ebx, ebp, esi, edi pushed; the
  // index lives in the low byte of the ecx slot (E-4), which is the list
  // vf's whole argument.
  def(0x0074f6c0, 0, 4, (R, g) => {
    const m = R.m, E = R.sp;
    m.w32(u32(E - 4), u32(g));
    saveReg(R, u32(E - 8), 'ebx');
    saveReg(R, u32(E - 0xc), 'ebp');
    saveReg(R, u32(E - 0x10), 'esi');
    saveReg(R, u32(E - 0x14), 'edi');
    const ebx0 = R.regs ? R.regs.ebx : undefined;
    let edi = u32(g), esi = R.regs ? R.regs.esi : undefined;
    for (;;) {
      let bl = 0;
      m.w8(u32(E - 4), 0);
      const rg = () => Object.assign({}, R.regs, { edi, ebp: u32(edi + 0x6c), esi,
        ebx: ebx0 === undefined || ebx0 === null ? undefined : lo(ebx0, bl) });
      if (m.i8(u32(edi + 0x74)) > 0) {
        for (;;) {
          esi = u32(V(R, u32(E - 0x1c), rg(), u32(edi + 0x6c), 0x24, m.u32(u32(E - 4))));
          const vb = u32(esi + 4 + m.u32(u32(m.u32(u32(esi + 4)) + 4)));
          const p = u32(V(R, u32(E - 0x18), rg(), vb, m.u8(u32(edi + 0x24)) === 0 ? 0x9c : 0x88));
          if ((C(R, u32(E - 0x1c), rg(), 0x00722600, null, p) & 0xff) !== 0) return esi;
          bl = (bl + 1) & 0xff;
          m.w8(u32(E - 4), bl);
          if (!(i8(bl) < m.i8(u32(edi + 0x74)))) break;
        }
      }
      const nx = u32(C(R, u32(E - 0x18), rg(), 0x0074f520, edi));
      if (nx === 0) return 0;
      edi = nx;
    }
  });

  // 00756af0 (thiscall on a club; flag; ret 4): the club's chairman-like
  // person: with the flag and a first team (+0x58 list, count +0x60), that
  // team's 0074f5b0 (1); else the first team whose staff group gives one
  // (0074f6c0); else +0xb4; else, with the object at 00d54f94, its virtual
  // base's vf +0x124 (+0x9c), vf +0x1e4 (the first team or 0) and 00722090
  // -> 007220b0's value; 0 without it. ecx, edi pushed (the count byte
  // kept at E-1, the index in the low byte of E-4); ebx, esi after the
  // first part.
  def(0x00756af0, 1, 4, (R, c, flag) => {
    const m = R.m, E = R.sp;
    c = u32(c);
    m.w32(u32(E - 4), c);
    saveReg(R, u32(E - 8), 'edi');
    const n = m.u8(u32(c + 0x60));
    m.w8(u32(E - 1), n);
    const rg = (o) => Object.assign({}, R.regs, { edi: c }, o || {});
    const list = u32(c + 0x58);
    if ((flag & 0xff) !== 0 && i8(n) > 0) {
      const t = u32(V(R, u32(E - 0x10), rg(), list, 0x24, 0));
      if (t !== 0) {
        const r = u32(C(R, u32(E - 0x10), rg(), 0x0074f5b0, t, 1));
        if (r !== 0) return r;
      }
    }
    saveReg(R, u32(E - 0xc), 'ebx');
    saveReg(R, u32(E - 0x10), 'esi');
    const ebx0 = R.regs ? R.regs.ebx : undefined;
    let bl = 0;
    m.w8(u32(E - 4), 0);
    const rb = () => rg({ esi: list, ebx: ebx0 === undefined || ebx0 === null ? undefined : lo(ebx0, bl) });
    if (i8(m.u8(u32(E - 1))) > 0) {
      for (;;) {
        const t = u32(V(R, u32(E - 0x18), rb(), list, 0x24, m.u32(u32(E - 4))));
        if (t !== 0) {
          const r = u32(C(R, u32(E - 0x14), rb(), 0x0074f6c0, t));
          if (r !== 0) return r;
        }
        bl = (bl + 1) & 0xff;
        m.w8(u32(E - 4), bl);
        if (!(i8(bl) < i8(m.u8(u32(E - 1))))) break;
      }
    }
    const b4 = m.u32(u32(c + 0xb4));
    if (b4 !== 0) return b4;
    const o = m.u32(0x00d54f94);                                             // untested from here
    if (o === 0) return 0;
    const vb = () => u32(o + 4 + m.u32(u32(m.u32(u32(o + 4)) + 4)));
    const r3 = rg({ esi: o });
    V(R, u32(E - 0x18), r3, vb(), 0x124, m.u32(u32(c + 0x9c)));
    const t = m.i8(u32(c + 0x60)) > 0 ? u32(V(R, u32(E - 0x18), r3, list, 0x24, 0)) : 0;
    V(R, u32(E - 0x18), r3, vb(), 0x1e4, t);
    return u32(C(R, u32(E - 0x14), r3, 0x007220b0, vb()));
  });

  // the +0xcc-based thunks 0076dc60, 0076dca0 .. 0076dce0 to 0075f3a0 ..
  // 0075f3f0 (0076dcc0 is W2-MD3's, game-day-md3.js)
  offThunk(0x0076dc60, 0, 4, -0xcc, 0x0075f3a0);
  for (let i = 0; i < 5; i++) if (i !== 2) offThunk(0x0076dca0 + 0x10 * i, 0, 4, -0xcc, 0x0075f3b0 + 0x10 * i);

  const api = { PORTS: P, SPEC, strstr };
  if (node && module.exports) module.exports = api;
  else root.CMGameDayWg = api;
})(this);
