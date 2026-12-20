// W2-CON: CONTRACT_MANAGER's slot-4 handler 005df060 with its
// time-message body (docs/game-day.md, W2-CON section), ported from
// cm0304.exe 4.1.5 by its disassembly.
//
//   005df060  CONTRACT_MANAGER slot 4 (whole). W2-H1 (game-day-h1.js)
//             ported it up to the body at 005df0c7; this file loads after
//             H1's and registers the whole function again (Object.assign
//             in game-load.js: the later one wins), because H1's port
//             stops at the body.
//   00435070  short date: is the other one later
//   005d8f60  the qsort comparator of its dated list
//   007d0970  a pointer list's vf 0x14 (remove entries from..to)
//   005d7cf0  the dated list's vf 0x28 (delete an entry)
//   00426a20  a dated entry's destructor
// Not ported (the next stops): 005ddfb0 (an entry due now) and 005dc790
// (the per-person check at 12:00), and what the 12:00 pass calls after it.
//
// Conventions as in game-day-h1.js / game-day-news.js: a port is fn(R, ecx,
// ...stack arguments); E is its entry esp; callees are entered at the
// original's esp for the call (`at` / `vat` of game-rules-base.js) with
// the callee-saved registers the original holds then (R.regs); this
// function's own saves are written from the register shadow. eax is
// followed in all 32 bits. Branches the days of save 222 do not take are
// ported from the disassembly and marked "untested".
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

  const P = {};
  const SPEC = {};
  function def(addr, args, ret, fn, extra) {
    P[addr] = fn;
    SPEC[addr] = Object.assign({ args, ret }, extra || {});
  }

  const C = (R, sp, regs, addr, ecx, ...args) => withRegs(R, regs, () => at(R, u32(sp), addr, ecx, ...args));
  const V = (R, sp, regs, obj, slot, ...args) => withRegs(R, regs, () => vat(R, u32(sp), u32(obj), slot, ...args));

  const DATE = 0x00d54f98, DAY = 0x00d54f9c, YEAR = 0x00d54f9e, TICK = 0x00d54fa0;
  const KEY_OBJ = 0x00d0d309;
  const PEOPLE = 0x00d54efc;
  const TEB = 0x0efe0000;

  // an SEH record at E-0xc .. E-4 (state -1), linked into fs:[0] when the
  // thread block is mapped; the returned function unlinks it (as
  // game-day-h1.js)
  function seh(R, E, handler) {
    const m = R.m;
    m.w32(u32(E - 4), 0xffffffff);
    m.w32(u32(E - 8), handler);
    if (!m.segments.some(g => g.base === TEB)) return () => {};
    m.w32(u32(E - 0xc), m.u32(TEB));
    m.w32(TEB, u32(E - 0xc));
    return () => m.w32(TEB, m.u32(u32(E - 0xc)));
  }

  // the virtual base of a record (ecx for its vf 0x90 / 0xdc / 0xe0):
  // r + 4 + [[r+4]+4]
  const vbase = (m, r) => u32(r + 4 + m.u32(u32(m.u32(u32(r + 4)) + 4)));

  // signed 32-bit remainder / quotient (idiv)
  const irem = (a, b) => (a | 0) % b;

  // a result set in al only: the rest of eax is what it held at entry
  // (R.regs.eax, when the caller knows it; else 0)
  const eaxIn = R => (R.regs && R.regs.eax !== undefined && R.regs.eax !== null ? u32(R.regs.eax) : 0);

  // 00435070 (thiscall on a short date; other; ret 4): al = 1 when other
  // is after this (year +6 unsigned, day +4 signed, tick +8 signed), else
  // 0. esi saved at E-4, ebx at E-8 on the tick compare. eax: ax holds
  // the last word read (other's year or day), the upper half is the
  // caller's.
  def(0x00435070, 1, 'u32', (R, s, o) => {
    const m = R.m, E = R.sp;
    saveReg(R, u32(E - 4), 'esi');
    let eax = eaxIn(R);
    const oy = m.u16(u32(o + 6)), ty = m.u16(u32(s + 6));
    eax = lo16(eax, oy);
    if (oy > ty) return lo(eax, 1);
    if (oy < ty) return lo(eax, 0);
    const od = m.u16(u32(o + 4)), td = m.u16(u32(s + 4));
    eax = lo16(eax, od);
    if (i16(od) > i16(td)) return lo(eax, 1);
    if (i16(od) < i16(td)) return lo(eax, 0);
    saveReg(R, u32(E - 8), 'ebx');
    return lo(eax, i8(m.u8(u32(o + 8))) > i8(m.u8(u32(s + 8))) ? 1 : 0);
  });

  // 007d0970 (thiscall on a pointer list {vftable, data +4, count +8};
  // from, to, del; ret 0xc): vf 0x14, remove entries from..to. ebx, ebp,
  // esi, edi saved at E-4 .. E-0x10. del (byte) set: vf 0x28(&data[i])
  // for each i in from..to (frees the entry). Then the entries after `to`
  // moved down to `from`, count += from - to - 1. eax: the new count.
  def(0x007d0970, 3, 'u32', (R, s, from, to, del) => {
    const m = R.m, E = R.sp;
    saveReg(R, u32(E - 4), 'ebx');
    saveReg(R, u32(E - 8), 'ebp');
    saveReg(R, u32(E - 0xc), 'esi');
    saveReg(R, u32(E - 0x10), 'edi');
    s = u32(s);
    const f = from | 0, t = to | 0;
    if (f <= t) {
      for (let i = f; i <= t; i++) {
        if ((m.u8(u32(E + 0xc)) & 0xff) !== 0) {
          V(R, E - 0x18, { ebx: u32(t), ebp: u32(f), esi: s, edi: u32(i), eax: m.u32(s) }, s, 0x28, u32(m.u32(u32(s + 4)) + 4 * i));
        }
      }
    }
    let k = t + 1;
    if (k < (m.u32(u32(s + 8)) | 0)) {
      let d = u32(4 * (k - t + f) - 4);
      do {
        const data = m.u32(u32(s + 4));
        m.w32(u32(d + data), m.u32(u32(data + 4 * k)));
        k++; d = u32(d + 4);
      } while (k < (m.u32(u32(s + 8)) | 0));
    }
    const n = u32(m.u32(u32(s + 8)) + (f - t - 1));
    m.w32(u32(s + 8), n);
    return n;
  });

  // 00426a20 (thiscall): the dated entry's destructor: its short date at
  // +4 gets the base date vftable (00ab53bc). eax untouched (the caller's).
  def(0x00426a20, 0, 'u32', (R, s) => {
    R.m.w32(u32(s + 4), 0x00ab53bc);
    return eaxIn(R);
  });

  // 005d7cf0 (thiscall on CONTRACT_MANAGER's dated list; p; ret 4): vf
  // 0x28, delete the entry *p: 00426a20 on it, freed (009740b0), *p = 0.
  // esi saved at E-4, edi at E-8. eax: the free's, or the caller's when
  // *p is 0 (untested).
  def(0x005d7cf0, 1, 'u32', (R, s, p) => {
    const m = R.m, E = R.sp;
    saveReg(R, u32(E - 4), 'esi');
    saveReg(R, u32(E - 8), 'edi');
    const e = m.u32(u32(p));
    let eax = eaxIn(R);
    if (e === 0) return eax;                              // untested
    eax = u32(C(R, E - 0xc, { esi: e, edi: u32(p), eax }, 0x00426a20, e));
    eax = u32(C(R, E - 0x10, { esi: e, edi: u32(p), eax }, 0x009740b0, null, e));
    m.w32(u32(p), 0);
    return eax;
  });

  // 005d8f60 (cdecl; pa, pb): the qsort comparator of CONTRACT_MANAGER's
  // dated list (pointers to entries with day +8, year +0xa, tick +0xc):
  // -1 when b is after a, 1 when before, 0 when the same. esi saved at
  // E-4.
  def(0x005d8f60, 2, 'u32', (R, _, pa, pb) => {
    const m = R.m, E = R.sp;
    saveReg(R, u32(E - 4), 'esi');
    const a = m.u32(u32(pa)), b = m.u32(u32(pb));
    const ya = m.u16(u32(a + 0xa)), yb = m.u16(u32(b + 0xa));
    const da = i16(m.u16(u32(a + 8))), db = i16(m.u16(u32(b + 8)));
    const ta = i8(m.u8(u32(a + 0xc))), tb = i8(m.u8(u32(b + 0xc)));
    if (yb > ya) return 0xffffffff;
    if (yb === ya) {
      if (db > da) return 0xffffffff;
      if (db === da && tb > ta) return 0xffffffff;
    }
    if (yb < ya) return 1;
    if (yb === ya) {
      if (db < da) return 1;
      if (db === da && tb < ta) return 1;
    }
    return 0;
  });

  // 005df060 CONTRACT_MANAGER (a, msg; ret 8): SEH (handler 00a62468);
  // ebx, ebp, esi saved at E-0x34 .. E-0x3c; the registry value o (key
  // 00d0d309) at E-0x28, a local date (1900, day 1) at E-0x20, state 0 at
  // E-4. a != 0 or msg == 0 returns a. Body (edi saved at E-0x40; the
  // time word of msg at E-0x30 by 009741b0):
  //   - midnight: the dated list +8 (data +0xc, count +0x10, 4-byte
  //     entries) sorted by 005d8f60 when 2 or more; the leading entries
  //     whose date (+4) is past (00435070 false stops the scan) removed by
  //     the list's vf 0x14(0, k-1, 1); the cursor +0x18 = 0;
  //   - from the cursor +0x18 on: an entry dated now (tick +0xc, day +8,
  //     year +0xa) goes to 005ddfb0, one in the past is passed over, one
  //     in the future ends the scan (the cursor stays on it);
  //   - 12:00: the dates in 7, 30, 91, 182, 365, 547 and 730 days
  //     (00995c20) into +0x20, +0x28, +0x30, +0x38, +0x40, +0x50, +0x48;
  //     then for every person i (the list at [00d54efc]): its contract
  //     (00722030), when it has one: day % 7 == 0: 005daba0; vf 0xdc of
  //     the contract's virtual base into E-0x2c (x); 005dc790(c, &x, &f);
  //     f clear: vf 0xe0 (y), y's vf 0x1c and vf 0x90 checks, 005d9890(c,
  //     y); x's vf 0x4c(3) z: on a whole number of years since x+0x14
  //     (00975ee0), x+0x10 += x+0x10 * z+4 / 100; then the person's club
  //     (vf 0x90, 0074d2f0) when not its vf 0x60: the 00722860 /
  //     00723610 checks, years from vf 0xa0 (00975770, / 365) > 1 and not
  //     below 0075b9b0's: 00761d90(club, 9, 0xf) on the contract.
  // 00435a40 (a debug read of o) is called between the parts as the
  // original does. eax: as the original leaves it.
  def(0x005df060, 2, 'u32', (R, s, a, msg) => {
    const m = R.m, E = R.sp;
    s = u32(s);
    const r0 = R.regs || {};
    const done = seh(R, E, 0x00a62468);
    try {
      saveReg(R, u32(E - 0x34), 'ebx');
      saveReg(R, u32(E - 0x38), 'ebp');
      saveReg(R, u32(E - 0x3c), 'esi');
      const o = u32(C(R, E - 0x44, { esi: s }, 0x009824d0, null, m.u8(KEY_OBJ)));
      m.w32(u32(E - 0x28), o);
      m.w32(u32(E - 0x20), 0x00ab53bc);
      m.w16(u32(E - 0x1c), 1);
      m.w16(u32(E - 0x1a), 0x76c);
      m.w32(u32(E - 4), 0);
      if (u32(a) !== 0) return u32(a);
      if (u32(msg) === 0) return 0;                       // untested

      // 005df0c7
      saveReg(R, u32(E - 0x40), 'edi');
      let ebx = 0, ebp = o, esi = s, edi = r0.edi;
      const rg = () => ({ ebx, ebp, esi, edi });
      let eax = u32(C(R, E - 0x48, rg(), 0x009741b0, u32(msg), u32(E - 0x30)));
      const time = m.u16(u32(E - 0x30));
      const dbg = sp => { eax = lo(eax, C(R, sp, rg(), 0x00435a40, ebp)); };

      if (time === 0) {
        dbg(E - 0x44);
        eax = m.u32(u32(esi + 0xc));
        edi = u32(esi + 8);
        if (eax !== 0) {
          const n = m.u32(u32(edi + 8));
          if ((n | 0) >= 2) {
            eax = u32(C(R, E - 0x54, rg(), 0x00a4010e, null, eax, n, 4, 0x005d8f60));
          }
        }
        eax = m.u32(u32(esi + 0x10));
        if ((eax | 0) > 0) {
          for (;;) {
            eax = u32(V(R, E - 0x48, rg(), edi, 0x24, ebx));
            eax = u32(C(R, E - 0x48, Object.assign(rg(), { eax }), 0x00435070, u32(eax + 4), DATE));
            if ((eax & 0xff) === 0) break;
            eax = m.u32(u32(esi + 0x10));
            ebx = u32(ebx + 1);
            if ((ebx | 0) >= (eax | 0)) break;
          }
          if (ebx !== 0) {
            ebx = u32(ebx - 1);
            eax = u32(V(R, E - 0x50, rg(), edi, 0x14, 0, ebx, 1));
          }
        }
        m.w32(u32(esi + 0x18), 0);
        dbg(E - 0x44);
      }

      // 005df150: the entries due by now
      dbg(E - 0x44);
      eax = m.u32(u32(esi + 0x18));
      if ((eax | 0) < (m.u32(u32(esi + 0x10)) | 0)) {
        edi = u32(esi + 8);
        for (;;) {
          eax = u32(V(R, E - 0x48, rg(), edi, 0x24, m.u32(u32(esi + 0x18))));
          const tk = m.u8(TICK), yr = m.u16(YEAR), dy = m.u16(DAY);
          ebx = lo(ebx, tk);
          ebp = lo16(ebp, dy);
          let next;
          if (tk === m.u8(u32(eax + 0xc)) && dy === m.u16(u32(eax + 8)) && yr === m.u16(u32(eax + 0xa))) {
            eax = u32(C(R, E - 0x48, rg(), 0x005ddfb0, esi, eax));
            next = true;
          } else {
            const ey = m.u16(u32(eax + 0xa)), ed = i16(m.u16(u32(eax + 8)));
            if (yr > ey) next = true;
            else if (yr < ey) next = false;
            else if (i16(dy) > ed) next = true;
            else if (i16(dy) < ed) next = false;
            else { next = i8(tk) > i8(m.u8(u32(eax + 0xc))); eax = lo(eax, next ? 1 : 0); }
          }
          if (!next) break;
          const k = u32(m.u32(u32(esi + 0x18)) + 1);
          m.w32(u32(esi + 0x18), k);
          eax = k;
          if ((k | 0) >= (m.u32(u32(esi + 0x10)) | 0)) break;
        }
        ebp = m.u32(u32(E - 0x28));
      }
      dbg(E - 0x44);
      if (m.u16(u32(E - 0x30)) !== 0x4b0) return eax;

      // 12:00
      dbg(E - 0x44);
      edi = m.u32(u32(m.u32(m.u32(PEOPLE)) + 8));
      m.w32(u32(E - 0x24), edi);
      const ahead = [[7, 0x20], [0x1e, 0x28], [0x5b, 0x30], [0xb6, 0x38], [0x16d, 0x40], [0x223, 0x50], [0x2da, 0x48]];
      for (const [n, off] of ahead) {
        eax = u32(C(R, E - 0x4c, rg(), 0x00995c20, DATE, u32(E - 0x18), n));
        m.w16(u32(esi + off + 2), m.u16(u32(eax + 6)));
        m.w16(u32(esi + off), m.u16(u32(eax + 4)));
      }
      ebx = 0;
      m.w32(u32(E + 8), 0);
      if ((edi | 0) > 0) {
        for (;;) {
          // the person i. untested from here on: save 222's 12:00 step
          // stops at 005dc790 (not ported) on its first person
          if (ebx === 0xffffffff) edi = 0;                // untested
          else {
            const S = m.u32(PEOPLE);
            eax = S;
            if ((ebx | 0) < (m.u32(u32(S + 0x14)) | 0)) {
              eax = u32(V(R, E - 0x48, rg(), u32(S + 0xc), 0x24, ebx));
            } else {
              const L = m.u32(S);
              if ((ebx | 0) < (m.u32(u32(L + 8)) | 0)) eax = u32(V(R, E - 0x48, rg(), L, 0x24, ebx));
              else eax = 0;                               // untested
            }
            edi = eax;
          }
          eax = u32(C(R, E - 0x44, rg(), 0x00722030, edi));
          ebp = eax;
          const p = edi;
          // no contract, or 005dc790's flag set: to 005df56e (ebx still i)
          if (ebp !== 0) {
            const c = ebp;
            const d = i16(m.u16(DAY));
            eax = u32(Math.trunc(d / 7));
            if (irem(d, 7) === 0) eax = u32(C(R, E - 0x48, rg(), 0x005daba0, esi, c));
            eax = u32(V(R, E - 0x44, rg(), vbase(m, c), 0xdc));
            m.w32(u32(E - 0x2c), eax);
            m.w8(u32(E + 4), 0);
            eax = u32(C(R, E - 0x50, rg(), 0x005dc790, esi, c, u32(E - 0x2c), u32(E + 4)));
            eax = lo(eax, m.u8(u32(E + 4)));
            if ((eax & 0xff) === 0) {
              eax = u32(V(R, E - 0x44, rg(), vbase(m, c), 0xe0));
              ebx = m.u32(u32(E - 0x2c));
              m.w32(u32(E + 4), eax);
              if (eax !== 0) {
                const y = eax;
                eax = u32(V(R, E - 0x44, rg(), y, 0x1c));
                if ((eax & 0xff) !== 2 && ebx !== 0) {
                  eax = u32(V(R, E - 0x44, rg(), vbase(m, c), 0x90));
                  if (eax !== 0) eax = u32(V(R, E - 0x44, rg(), vbase(m, c), 0x90));
                }
                eax = u32(C(R, E - 0x4c, rg(), 0x005d9890, esi, c, m.u32(u32(E + 4))));
              }
              if (ebx !== 0) {
                const x = ebx;
                eax = u32(V(R, E - 0x48, rg(), x, 0x4c, 3));
                m.w32(u32(E + 4), eax);
                if (eax !== 0) {
                  eax = u32(C(R, E - 0x48, rg(), 0x00975ee0, DATE, u32(x + 0x14)));
                  if (irem(eax, 0x16d) === 0) {
                    const z = m.u32(u32(E + 4));
                    ebp = m.u32(u32(x + 0x10));
                    const prod = Math.imul(m.u32(u32(z + 4)), ebp);
                    const q = (prod / 100) | 0;           // imul 0x51eb851f, sar 5, + sign: truncated
                    eax = u32(q + ebp);
                    m.w32(u32(x + 0x10), eax);
                  } else eax = u32(Math.trunc((eax | 0) / 0x16d));
                }
              }
              // 005df452: the person's club
              eax = u32(V(R, E - 0x44, rg(), p, 0x90));
              if (eax !== 0) {
                eax = u32(V(R, E - 0x44, rg(), p, 0x90));
                eax = u32(C(R, E - 0x44, rg(), 0x0074d2f0, eax));
                ebx = eax;
                eax = u32(V(R, E - 0x44, rg(), p, 0x60));
                if (eax !== ebx) {
                  const club = () => {
                    eax = u32(V(R, E - 0x44, rg(), p, 0x90));
                    eax = u32(C(R, E - 0x44, rg(), 0x0074d2f0, eax));
                    return eax;
                  };
                  let go;       // to 005df4f5
                  let stop = false;
                  if (m.u8(u32(club() + 0xa5)) === 2) {
                    const cl = club();
                    eax = u32(C(R, E - 0x48, rg(), 0x00722860, p, cl));
                    go = (eax & 0xff) === 0;
                  } else go = false;
                  if (!go) {
                    if (m.u8(u32(club() + 0xa5)) === 2) stop = true;
                    else {
                      eax = u32(V(R, E - 0x4c, rg(), p, 0x90));
                      eax = u32(C(R, E - 0x50, rg(), 0x00723610, p, eax, 1, 1));
                      if ((eax & 0xff) === 0) stop = true;
                    }
                  }
                  if (!stop) {
                    // 005df4f5
                    eax = u32(V(R, E - 0x44, rg(), p, 0xa0));
                    eax = u32(C(R, E - 0x48, rg(), 0x00975770, DATE, eax));
                    const ecx = eax | 0;
                    const hi = Number((BigInt(ecx) * BigInt(0xb38cf9b1 | 0)) >> 32n) | 0;
                    let edx = (hi + ecx) | 0;
                    edx >>= 8;
                    ebp = u32(edx + (edx >>> 31));
                    eax = u32(Math.imul(ecx, 0xb38cf9b1 | 0));
                    if (i16(ebp) > 1) {
                      club();
                      eax = u32(C(R, E - 0x44, rg(), 0x0075b9b0, eax));
                      eax = lo16(eax, i8(eax & 0xff));
                      if (!(i16(ebp) < i16(eax))) {
                        eax = u32(V(R, E - 0x4c, rg(), p, 0x90));
                        eax = u32(C(R, E - 0x4c, rg(), 0x0074d2f0, eax));
                        const cl = eax;
                        eax = u32(C(R, E - 0x50, rg(), 0x00722030, p));
                        eax = u32(C(R, E - 0x50, rg(), 0x00761d90, eax, cl, 9, 0xf));
                      }
                    }
                  }
                }
              }
              // 005df56a
              ebx = m.u32(u32(E + 8));
            }
          }
          // 005df56e
          eax = m.u32(u32(E - 0x24));
          ebx = u32(ebx + 1);
          m.w32(u32(E + 8), ebx);
          if ((ebx | 0) >= (eax | 0)) break;
        }
        ebp = m.u32(u32(E - 0x28));
      }
      dbg(E - 0x44);
      return eax;
    } finally {
      done();
    }
  });

  const api = { PORTS: P, SPEC };
  if (node && module.exports) module.exports = api;
  else root.CMGameDayCon = api;
})(this);
