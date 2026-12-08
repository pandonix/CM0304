// Spreading the slots of one line of a manager's TACTICS over the sides
// (P3-E2, the 4d subtrees): 00966bc0 and its caller 0096bcc0. Ported from
// cm0304.exe 4.1.5 (the target, plan D3) and compared with it function by
// function (tools/match-oracle/groups_p3e2.py). Addresses are 4.1.5 entry
// points; the 4.1.0 partner follows in brackets. 4.1.5 moved the TACTICS
// from MATCH_MANAGER +0x8ec to +0x8f0; nothing else changed.
//
// The side bits of position flags: 0x800 and 0x80 the two flanks, 0x400 and
// 0x100 the inner sides, 0x200 the centre. A manager's byte +0x868 + i says
// whether slot i is in use.
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const TS = node ? require('./tactic-slots.js') : root.CMTacticSlots;

  const TACTICS = 0x8f0, IN_USE = 0x868;
  const used = (m, g, i) => m.u8(g + IN_USE + i) !== 0;
  const w16 = v => v & 0xffff;

  // The original's mode 3 runs until the line holds both inner sides and
  // the centre; when no slot can move it never returns (the slots' flags
  // carry bits besides line and side, or repeat). The port stops there
  // (and after 1000 rounds, a cycle of moves).
  const ENDLESS = 'line-balance: endless loop in the original (00966bc0 mode 3)';

  // 00966bc0 (0095a7e0), thiscall on a MATCH_MANAGER g: move slots of the
  // line `pos` (line bit) so the line's sides suit `n` slots. `get` / `set`
  // read and write the line's combined flags (a u16 the original reaches
  // through a pointer); `mark` is called where the original sets its
  // "changed" byte. n is the original's u16 argument.
  function balanceLine(m, g, get, set, n, pos, mark, get200 = () => get() & 0x200) {
    const t = g + TACTICS;
    n = w16(n);
    pos >>>= 0;
    // replace the slot found by its flags f with pos | side, then take
    // `drop` off the line flags and put `add` on; the line flags are read
    // again after the call, as the original does
    const move = (f, side, drop, add) => {
      TS.replaceSlot(m, t, f, w16(pos | side));
      set(w16((get() & ~drop) | add));
      mark();
    };
    if (n === 4) {
      if (!get200()) return;
      for (let i = 0; i < 11; i++) {
        if (!used(m, g, i)) continue;
        const f = TS.mainFlags(m, t, i);
        if (f !== w16(pos | 0x200)) continue;
        const c = get();
        let v;
        if (!(c & 0x800)) v = pos | 0x800;
        else if (!(c & 0x80)) v = pos | 0x80;
        else if (!(c & 0x400)) v = pos | 0x400;
        else if (!(c & 0x100)) v = pos | 0x100;
        else v = 0;
        TS.replaceSlot(m, t, f, w16(v));
        mark();
        return;
      }
      return;
    }
    if (n === 3) {
      for (let round = 0; ; round++) {
        if (round > 1000) throw new Error(ENDLESS);
        const c0 = get();
        if ((c0 & 0x200) && (c0 & 0x400) && (c0 & 0x100)) return;
        let moved = false;
        for (let pass = 0; pass < 2; pass++) {
          let i = 0;
          for (; i < 11; i++) {
            if (!used(m, g, i)) continue;
            const f = TS.mainFlags(m, t, i);
            if (pass !== 0) {
              if (f === w16(pos | 0x800)) {
                const c = get();
                if (!(c & 0x400)) move(f, 0x400, 0x800, 0x400);
                else if (!(c & 0x200)) move(f, 0x200, 0x800, 0x200);
                else move(f, 0x100, 0x800, 0x100);
                break;
              }
              if (f === w16(pos | 0x80)) {
                const c = get();
                if (!(c & 0x100)) move(f, 0x100, 0x80, 0x100);
                else if (!(c & 0x200)) move(f, 0x200, 0x80, 0x200);
                else move(f, 0x400, 0x80, 0x400);
                break;
              }
            }
            if (f === w16(pos | 0x400) && !get200()) {
              move(f, 0x200, 0x400, 0x200);
              pass = 1;
              break;
            }
            if (f === w16(pos | 0x100) && !get200()) {
              move(f, 0x200, 0x100, 0x200);
              pass = 1;
              break;
            }
          }
          if (i < 11) moved = true;
        }
        if (!moved) throw new Error(ENDLESS);
      }
    }
    if (n === 2) {
      for (let i = 0; i < 11; i++) {
        if (!used(m, g, i)) continue;
        const f = TS.mainFlags(m, t, i);
        if (!(f & pos & 0xffff)) continue;
        let drop;
        if (f & 0x800) drop = 0x800;
        else if (f & 0x80) drop = 0x80;
        else if (f & 0x200) drop = 0x200;
        else continue;
        const c = get();
        if (!(c & 0x400)) move(f, 0x400, drop, 0x400);
        else if (!(c & 0x100)) move(f, 0x100, drop, 0x100);
      }
      return;
    }
    if (n === 1) {
      if (get200()) return;
      for (let i = 0; i < 11; i++) {
        if (!used(m, g, i)) continue;
        const f = TS.mainFlags(m, t, i);
        if (f & pos & 0xffff) {
          TS.replaceSlot(m, t, f, w16(pos | 0x200));
          mark();
          return;
        }
      }
    }
  }

  // The same with the line flags and the changed byte in memory, as the
  // original's arguments (p, n, pos, changed).
  function balanceLineAt(m, g, p, n, pos, changed) {
    // a test of 0x200 alone reads the high byte only (test byte [p + 1], 2)
    balanceLine(m, g, () => m.u16(p), v => m.w16(p, v), n, pos, () => m.w8(changed, 1),
      () => (m.u8(p + 1) & 2) << 8);
  }

  // 0096bcc0 (0095f560), thiscall on a MATCH_MANAGER g: unless the low two
  // bits of +0x878 are set, clear the main flags of every slot not in use,
  // count the used slots of each outfield line (2 .. 0x40; keeper slots
  // aside) and gather their flags, then balance each line (00966bc0).
  function balanceLines(m, g) {
    if (m.u32(g + 0x878) & 3) return;
    const t = g + TACTICS;
    const LINES = [2, 4, 8, 0x10, 0x20, 0x40];
    const count = [0, 0, 0, 0, 0, 0], flags = [0, 0, 0, 0, 0, 0];
    for (let i = 0; i < 11; i++) {
      if (!used(m, g, i)) {
        TS.setMain(m, t, i, 0);
        continue;
      }
      const f = TS.mainFlags(m, t, i);
      if (f & 1) continue;
      const k = LINES.findIndex(b => f & b);
      if (k < 0) continue;
      count[k] = (count[k] + 1) & 0xff;
      flags[k] |= f;
    }
    // the original passes the line-2 counter as everyone's changed byte;
    // nothing reads it afterwards
    for (let k = 0; k < 6; k++) {
      const n = (count[k] << 24) >> 24;
      balanceLine(m, g, () => flags[k] & 0xffff, v => { flags[k] = v; }, n, LINES[k], () => {});
    }
  }

  const api = { balanceLine, balanceLineAt, balanceLines, ENDLESS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMLineBalance = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
