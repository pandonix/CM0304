// W2-NEWS: NEWS_MANAGER's slot-4 handler 0064b460 with its time-message
// body (docs/game-day.md, W2-NEWS section), ported from cm0304.exe 4.1.5 by
// its disassembly.
//
//   0064b460  NEWS_MANAGER slot 4 (whole). W2-H1 (game-day-h1.js) ported it
//             up to the body at 0064b4b3; this file loads after H1's and
//             registers the whole function again (Object.assign in
//             game-load.js: the later one wins), because H1's port does not
//             take the message argument the body needs.
//   00649cf0  the comparator of its qsort (pending items by date)
//   0048cab0  an item's kind +0x1c is 0xfe or 0xfd
//   0043bae0  the registry value's "news waiting" stamp
//   0064b2a0  the pending-item array's vf 0x1c (entry i)
//   0064ba90  the pending-item array's vf 0x10 (remove entry i; the
//             ordered path only)
//
// Conventions as in game-day-h1.js / game-day-hnp.js: a port is
// fn(R, ecx, ...stack arguments); E is its entry esp; callees are entered
// at the original's esp for the call (`at` / `vat` of game-rules-base.js)
// with the callee-saved registers the original holds then (R.regs); this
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

  // 0048cab0 (thiscall): 1 when byte +0x1c is 0xfe or 0xfd, else 0
  def(0x0048cab0, 0, 'u32', (R, s) => {
    const k = R.m.u8(u32(s + 0x1c));
    return k === 0xfe || k === 0xfd ? 1 : 0;
  });

  // 0064b2a0 (thiscall on the pending-item array; i; ret 4): vf 0x1c, the
  // address of entry i (data +4, 0x14 bytes each) when 0 <= i < count +8,
  // else 0 (untested)
  def(0x0064b2a0, 1, 'u32', (R, s, i) => {
    const m = R.m;
    if ((i | 0) < 0 || (i | 0) >= (m.u32(u32(s + 8)) | 0)) return 0;   // untested
    return u32(m.u32(u32(s + 4)) + 0x14 * i);
  });

  // 0064ba90 (thiscall on the pending-item array; i, ordered, x; ret 0xc):
  // vf 0x10, remove entry i. ebx saved at E-4, esi at E-8. ordered (byte)
  // set or i the last: entries i+1 .. count-1 moved down one (dword +0,
  // dword +4, the short date +8 by 00435240; edi saved at E-0xc), then
  // count -1. Not ordered: the swap with the last entry (0064bb10) and vf
  // 0x10(count-1, 1, 1) are not ported (untested: NEWS passes 1).
  // eax: 00435240's when an entry moved, else al = ordered over the
  // caller's eax (taken as 0 here: no caller reads it).
  def(0x0064ba90, 3, 'u32', (R, s, i, ordered) => {
    const m = R.m, E = R.sp;
    saveReg(R, u32(E - 4), 'ebx');
    saveReg(R, u32(E - 8), 'esi');
    let n = m.u32(u32(s + 8));
    if ((ordered & 0xff) === 0 && (i | 0) !== ((n - 1) | 0)) {
      throw new Error('0x0064baa8 not ported (0064ba90: the unordered removal)');
    }
    let eax = lo(0, ordered);
    if ((i | 0) < ((n - 1) | 0)) {
      saveReg(R, u32(E - 0xc), 'edi');
      let k = i | 0, edi = u32(k * 0x14);
      do {
        const e = u32(m.u32(u32(s + 4)) + edi);
        m.w32(e, m.u32(u32(e + 0x14)));
        m.w32(u32(e + 4), m.u32(u32(e + 0x18)));
        eax = u32(C(R, E - 0x14, { ebx: u32(k), esi: u32(s), edi }, 0x00435240, u32(e + 8), u32(e + 0x1c)));
        n = m.u32(u32(s + 8));
        k++; edi = u32(edi + 0x14);
      } while (k < ((n - 1) | 0));
    }
    m.w32(u32(s + 8), u32(m.u32(u32(s + 8)) - 1));
    return eax;
  });

  // 00649cf0 (cdecl; a, b): the qsort comparator of the pending items
  // (date: +0xe u16 year, +0xc i16 day, +0x10 i8 tick): 1 when b's date is
  // after a's, -1 when before, else 0 (a later item sorts first)
  def(0x00649cf0, 2, 'u32', (R, _, a, b) => {
    const m = R.m;
    const ya = m.u16(u32(a + 0xe)), yb = m.u16(u32(b + 0xe));
    const da = i16(m.u16(u32(a + 0xc))), db = i16(m.u16(u32(b + 0xc)));
    const ta = i8(m.u8(u32(a + 0x10))), tb = i8(m.u8(u32(b + 0x10)));
    if (yb > ya) return 1;
    if (yb === ya) {
      if (db > da) return 1;
      if (db === da && tb > ta) return 1;
    }
    if (yb < ya) return 0xffffffff;
    if (yb === ya) {
      if (db < da) return 0xffffffff;
      if (db === da && tb < ta) return 0xffffffff;
    }
    return 0;
  });

  // 0043bae0 (thiscall on the registry value): +0x10a set: returns.
  // +0xfc clear: tail call 0043ad80(0, 0) (untested). Else the game date
  // (day, year, tick) into the short date at +0xe4 and a tail jump to
  // 00995d40 with ecx = this+0xe4. eax: as the original leaves it.
  def(0x0043bae0, 0, 'u32', (R, s) => {
    const m = R.m, E = R.sp;
    const f = m.u8(u32(s + 0x10a));
    if (f !== 0) return f;                                // untested
    if (m.u8(u32(s + 0xfc)) === 0) {                      // untested
      return at(R, u32(E - 0xc), 0x0043ad80, u32(s), 0, 0);
    }
    const d = u32(s + 0xe4);
    m.w16(u32(d + 6), m.u16(YEAR));
    m.w16(u32(d + 4), m.u16(DAY));
    m.w8(u32(d + 8), m.u8(TICK));
    // jmp: 00995d40 runs on this frame (entry esp E)
    return at(R, E, 0x00995d40, d);
  });

  // 0064b460 NEWS_MANAGER (a, msg; ret 8): frame sub 8; esi saved at
  // E-0xc, this at E-8, the registry value o (key 00d0d309) at E-4.
  // o == 0: the error report 00981500 (untested). o's 006e02b0 clear or
  // a != 0: returns. Else (ebx, ebp, edi saved at E-0x10 .. E-0x18):
  //   - the time word of msg (HHMM; 009741b0 into the argument slot E+4);
  //   - flag +0x21 clear, items (+0x10 array: data +0x14, count +0x18,
  //     0x14-byte entries {item, person, ..., +0xc day, +0xe year, +0x10
  //     tick}) and the time 10:00, 14:00, 18:00 or 22:00: from the last
  //     entry down, an entry whose person is free (+0xa2 clear, +0xa0 not
  //     -2) and whose item is of kind 0xfe, or (14:00 only) of kind 0xfd
  //     with +0x1e bit 0 clear, sets +0x21 and ends the scan;
  //   - +0x20 set and 2 or more entries: qsort by date (00649cf0);
  //   - from the last entry down: an item of kind 0xfe/0xfd gets vf 0x48
  //     (person); an entry dated before now, or whose item is of another
  //     kind, is dropped (kind 0xfe/0xfd: vf 0x34; 0xfd back: the item is
  //     marked done (+0x1e |= 8, +0x1c = 0xff, +0x1d = 2), else vf 0x50
  //     (person); then the array's vf 0x10 (index, 1, 1)); one not yet due
  //     with a free person and +0x21 clear sets +0x21: kind 0xfe at the
  //     four times above (and ends the scan), kind 0xfd at 18:00 with
  //     +0x1e bit 0 clear and its date (+0xc) today;
  //   - +0x21 set: 0043bae0 on o, and +0x21 cleared.
  // eax: as the original leaves it.
  def(0x0064b460, 2, 'u32', (R, s, a, msg) => {
    const m = R.m, E = R.sp;
    s = u32(s);
    saveReg(R, u32(E - 0xc), 'esi');
    m.w32(u32(E - 8), s);
    const r0 = R.regs || {};
    const o = u32(C(R, E - 0x14, { esi: s }, 0x009824d0, null, m.u8(KEY_OBJ)));
    m.w32(u32(E - 4), o);
    if (o === 0) {                                        // untested
      C(R, E - 0x1c, { esi: s }, 0x00981500, null, 0, 0x00bf6718, 0);
      return 0;
    }
    let eax = lo(o, u32(C(R, E - 0x10, { esi: s }, 0x006e02b0, o)));
    if ((eax & 0xff) === 0) return eax;                   // untested: the flag is set
    if (u32(a) !== 0) return u32(a);

    saveReg(R, u32(E - 0x10), 'ebx');
    saveReg(R, u32(E - 0x14), 'ebp');
    saveReg(R, u32(E - 0x18), 'edi');
    let ebx = r0.ebx, ebp = r0.ebp, edi = r0.edi, esi = s;
    const rg = () => ({ ebx, ebp, edi, esi });
    eax = u32(C(R, E - 0x20, rg(), 0x009741b0, u32(msg), u32(E + 4)));
    const time = () => m.u16(u32(E + 4));
    const four = w => w === 0x3e8 || w === 0x578 || w === 0x708 || w === 0x898;
    const flag = () => { m.w8(u32(s + 0x21), 1); };

    // the scan for a waiting item at the four times
    eax = lo(eax, m.u8(u32(s + 0x21)));
    let n = m.u32(u32(s + 0x18));
    if ((eax & 0xff) === 0 && n !== 0) {
      eax = lo16(eax, time());
      if (four(time())) {
        ebp = u32(n - 1);
        if ((ebp | 0) >= 0) {
          edi = u32(s + 0x10);
          for (;;) {
            eax = u32(V(R, E - 0x20, rg(), edi, 0x1c, ebp));
            const p = m.u32(u32(eax + 4));
            if (!(m.u8(u32(p + 0xa2)) !== 0 || m.u16(u32(p + 0xa0)) === 0xfffe)) {
              esi = m.u32(eax);
              if (m.u8(u32(esi + 0x1c)) === 0xfe) { eax = s; flag(); esi = s; break; }
              eax = u32(C(R, E - 0x1c, rg(), 0x0048cab0, esi));
              if ((eax & 0xff) !== 0 && m.u16(u32(E + 4)) === 0x578 &&
                  (m.u8(u32(esi + 0x1e)) & 1) === 0) { eax = s; flag(); esi = s; break; }  // untested
              esi = s;
            }
            ebp = u32(ebp - 1);
            if ((ebp | 0) < 0) break;
          }
        }
      }
    }

    // sort by date
    eax = lo(eax, m.u8(u32(s + 0x20)));
    if ((eax & 0xff) !== 0) {
      const base = m.u32(u32(s + 0x14));
      if (base !== 0) {
        eax = m.u32(u32(s + 0x18));
        if ((eax | 0) >= 2) C(R, E - 0x2c, rg(), 0x00a4010e, null, base, eax, 0x14, 0x00649cf0);
      }
    }

    // every entry, from the last
    ebx = u32(m.u32(u32(s + 0x18)) - 1);
    if ((ebx | 0) >= 0) {
      ebp = u32(s + 0x10);
      do {
        eax = u32(V(R, E - 0x20, rg(), ebp, 0x1c, ebx));
        esi = eax;
        let it = m.u32(esi);
        let k = m.u8(u32(it + 0x1c));
        if (k === 0xfe || k === 0xfd) eax = u32(V(R, E - 0x20, rg(), it, 0x48, m.u32(u32(esi + 4))));
        const iy = m.u16(u32(esi + 0xe)), gy = m.u16(YEAR);
        const id = i16(m.u16(u32(esi + 0xc))), gd = i16(m.u16(DAY));
        const gt = i8(m.u8(TICK)), itk = i8(m.u8(u32(esi + 0x10)));
        let drop;
        if (gy > iy) { eax = lo16(eax, iy); drop = true; }
        else if (gy < iy) { eax = lo16(eax, iy); drop = false; }
        else if (gd > id) { eax = lo16(eax, id); drop = true; }
        else if (gd < id) { eax = lo16(eax, id); drop = false; }
        else { drop = gt > itk; eax = lo(eax, drop ? 1 : 0); }
        if (!drop) {
          edi = m.u32(esi);
          eax = lo(eax, m.u8(u32(edi + 0x1c)));
          k = eax & 0xff;
          if (!(k === 0xfe || k === 0xfd)) drop = true;
        }
        if (drop) {
          // 0064b68d
          const c = m.u32(esi);
          eax = lo(eax, m.u8(u32(c + 0x1c)));
          k = eax & 0xff;
          if (k === 0xfe || k === 0xfd) {
            eax = u32(V(R, E - 0x1c, rg(), c, 0x34));
            if ((eax & 0xff) === 0xfd) {
              esi = m.u32(esi);
              m.w8(u32(esi + 0x1e), m.u8(u32(esi + 0x1e)) | 8);
              m.w8(u32(esi + 0x1c), 0xff);
              m.w8(u32(esi + 0x1d), 2);
            } else {
              eax = u32(V(R, E - 0x20, rg(), m.u32(esi), 0x50, m.u32(u32(esi + 4))));
            }
          }
          eax = u32(V(R, E - 0x28, rg(), ebp, 0x10, ebx, 1, 1));
        } else {
          // 0064b5f9: edi = the item, kind 0xfe/0xfd
          esi = m.u32(u32(esi + 4));
          eax = lo(eax, m.u8(u32(esi + 0xa2)));
          if ((eax & 0xff) === 0 && m.u16(u32(esi + 0xa0)) !== 0xfffe) {
            eax = s;
            if (m.u8(u32(s + 0x21)) === 0) {
              const w = time();
              esi = lo16(esi, w);
              if (m.u8(u32(edi + 0x1c)) === 0xfe && four(w)) { flag(); break; }
              eax = u32(C(R, E - 0x1c, rg(), 0x0048cab0, edi));
              if ((eax & 0xff) !== 0 && w === 0x708 && (m.u8(u32(edi + 0x1e)) & 1) === 0) {
                eax = u32(C(R, E - 0x20, rg(), 0x00401200, u32(edi + 0xc), DATE));
                if ((eax & 0xff) !== 0) flag();
              }
            }
          }
        }
        ebx = u32(ebx - 1);
      } while ((ebx | 0) >= 0);
      esi = s;
    }

    eax = lo(eax, m.u8(u32(esi + 0x21)));
    ebx = r0.ebx; ebp = r0.ebp; edi = r0.edi;
    if ((eax & 0xff) !== 0) {
      eax = u32(C(R, E - 0x10, rg(), 0x0043bae0, o));
      m.w8(u32(esi + 0x21), 0);
    }
    return eax;
  });

  const api = { PORTS: P, SPEC };
  if (node && module.exports) module.exports = api;
  else root.CMGameDayNews = api;
})(this);
