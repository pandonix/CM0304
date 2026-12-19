// W2-LP: the main loop of the day advance (docs/game-day.md 1.3, 1.5 and 2),
// ported from cm0304.exe 4.1.5 by its disassembly: GAME's slot 3 (the game
// tick 0043f9d0), the broadcast of the time message to every process
// (00982380 -> 009961c0, whose slot-4 call is 00996206), the kernel's
// delivery of its local message queue (009984b0, slot-5 call 009984eb), the
// clock (0072c490), the process list look-ups (009822c0, 009822a0), the
// message's seek (0097f1d0, the broadcast's vf2 call) and the shared stubs
// of the process vftables (00401870 slot 3, 0045fb70 slot 4, 004518a0
// slot 5).
//
// The per-process handlers the broadcast and the delivery call (slot 4 and
// slot 5 of each manager) are not ported here: they belong to the later
// relays (match day, fixtures, news, ...). An unported one throws Unported
// by itself, so the L0 step stops at it; tools/game-oracle/w2s_steps.js
// --splice runs the L0 step with those handlers taken from their L1
// records instead.
//
// Conventions as in game-matchday-b6.js: a port is fn(R, ecx, ...stack
// arguments); E is its entry esp (R.sp when called, the return address
// slot); callees are entered at the original's esp for the call (`at` /
// `vat` of game-rules-base.js); the callee-saved registers each callee gets
// are set in the register shadow R.regs as the original holds them, and
// this function's own saves are written from it (W1-DS). Branches the day
// of save 222 does not take are ported from the disassembly and marked
// "untested", or throw Unported where they need code nobody ported (each
// says which).
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const B = node ? require('./game-rules-base.js') : root.CMGameRulesBase;
  const { at, vat, withRegs, saveReg } = B;

  const u32 = v => v >>> 0;
  const i8 = v => (v << 24) >> 24;
  const i16 = v => (v << 16) >> 16;

  class Unported extends Error {}

  const P = {};
  const SPEC = {};
  function def(addr, args, ret, fn, extra) {
    P[addr] = fn;
    SPEC[addr] = Object.assign({ args, ret }, extra || {});
  }

  const TEB = 0x0efe0000;
  const REGISTRY = 0x00eee4fc;            // the process list / registry object
  const GAME_DATE = 0x00d54f98;           // the game's date (day +4, year +6, period +8)
  const DAY = 0x00d54f9c, YEAR = 0x00d54f9e, PERIOD = 0x00d54fa0;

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

  // the time of day of the period byte as GAME computes it (HHMM: period p
  // > 0 is ((p-1)/4 + 6) * 100 + ((p-1) % 4) * 15, both truncated; 0 is 0)
  function timeOfDay(m) {
    const c = i8(m.u8(PERIOD));
    if (c === 0) return 0;
    const x = c - 1;
    return u32((((x / 4) | 0) + 6) * 100 + (x % 4) * 15);
  }

  // ---------------------------------------------------------------------
  // the shared stubs of the process vftables
  // ---------------------------------------------------------------------

  // 00401870: `xor eax, eax; ret` (slot 3 of most processes)
  def(0x00401870, 0, 'u32', () => 0);
  // 0045fb70: `ret 8` (slot 4 of the processes without a time handler)
  def(0x0045fb70, 2, null, () => undefined);
  // 004518a0: `ret 0xc` (slot 5 of the processes without a message handler)
  def(0x004518a0, 3, null, () => undefined);

  // ---------------------------------------------------------------------
  // the process list
  // ---------------------------------------------------------------------

  // 009822c0: the number of processes (+8 of the list at 00eee4fc), 0
  // without a list
  def(0x009822c0, 0, 'u32', (R) => {
    const o = R.m.u32(REGISTRY);
    return o === 0 ? 0 : R.m.u32(u32(o + 8));
  });
  // 009822a0 (cdecl; i): process i (the list's vf9, 0079e100), 0 without
  // a list. Pushes i again for the virtual call (tail position).
  def(0x009822a0, 1, 'u32', (R, _, i) => {
    const o = R.m.u32(REGISTRY);
    if (o === 0) return 0;                 // untested: there is always a list
    return u32(vat(R, u32(R.sp - 8), o, 0x24, i));
  });

  // 0097f1d0 (thiscall; pos; MESSAGE vf2): seek: 0 <= pos < length (+0x20,
  // signed) sets the position +0x1c, al = 1; otherwise al = 0. The upper
  // bytes of eax keep pos.
  def(0x0097f1d0, 1, 'u8', (R, s, pos) => {
    const m = R.m;
    const p = pos | 0;
    if (p < 0 || p >= m.i32(u32(s + 0x20))) return u32(p & ~0xff);
    m.w32(u32(s + 0x1c), u32(p));
    return u32((p & ~0xff) | 1);
  });

  // ---------------------------------------------------------------------
  // the broadcast
  // ---------------------------------------------------------------------

  // 00982380 (thiscall, ignores this; a, msg; ret 8): the kernel is
  // process 0 of the list cast to KERNEL (vf9(0), then __RTDynamicCast with
  // the PROCESS and KERNEL type descriptors 00d0c4cc, 00d0d2e8); the
  // broadcast 009961c0 runs on it by a tail jump (same esp, same
  // arguments). Without a list or a kernel nothing happens.
  def(0x00982380, 2, null, (R, _t, a, msg) => {
    const m = R.m;
    const E = R.sp;
    const o = m.u32(REGISTRY);
    if (o === 0) return;                   // untested
    m.w32(u32(E - 4), 0);
    m.w32(u32(E - 8), 0x00d0d2e8);
    m.w32(u32(E - 0xc), 0x00d0c4cc);
    m.w32(u32(E - 0x10), 0);
    const p = u32(vat(R, u32(E - 0x18), o, 0x24, 0));
    const k = u32(at(R, u32(E - 0x18), 0x00a40114, null, p, 0, 0x00d0c4cc, 0x00d0d2e8, 0));
    if (k === 0) return;                   // untested
    R.call(0x009961c0, k, a, msg);
  });

  // 009961c0 (thiscall on the kernel; a, msg; ret 8): for every process i
  // of the list (009822c0 of them; 009822a0(i), skipped when 0): the
  // message (when there is one) is sought back to 0 (vf2), then the
  // process's slot 4 gets (a, msg) at call 00996206. Registers there: ebx
  // = i, esi = the process, edi = msg, ebp = the count.
  def(0x009961c0, 2, null, (R, k, a, msg) => {
    const m = R.m;
    const E = R.sp;
    saveReg(R, u32(E - 4), 'ebp');
    const n = u32(at(R, u32(E - 8), 0x009822c0, null));
    if (n === 0) return;                   // untested
    saveReg(R, u32(E - 8), 'ebx');
    if ((n | 0) <= 0) return;              // untested
    saveReg(R, u32(E - 0xc), 'esi');
    saveReg(R, u32(E - 0x10), 'edi');
    const edi = u32(msg);
    for (let i = 0; i < (n | 0); i++) {
      m.w32(u32(E - 0x14), i);
      const p = u32(withRegs(R, { ebx: i, ebp: n, edi },
        () => at(R, u32(E - 0x18), 0x009822a0, null, i)));
      if (p === 0) continue;               // the list's empty slots
      withRegs(R, { ebx: i, esi: p, edi, ebp: n }, () => {
        if (edi !== 0) vat(R, u32(E - 0x18), edi, 8, 0);
        vat(R, u32(E - 0x1c), p, 0x10, a, edi);
      });
    }
  });

  // ---------------------------------------------------------------------
  // the kernel's delivery of its local message queue
  // ---------------------------------------------------------------------

  // 009984b0 (thiscall on the kernel): the queue at +0x38 (count), +0x3c
  // (head), +0x40 (tail), +0x44 (cursor); nodes {msg, next +4, prev +8}.
  // For each queued message (count taken at entry): the target process
  // (009822a0 of the message's byte +0x24) gets slot 5 (msg, byte +0x25,
  // -1) at call 009984eb; the node is unlinked, the message destroyed
  // (009967b0) and freed, then the node freed. Save 222's day never has a
  // queued message (every call a no-op), so everything past the count test
  // is untested.
  def(0x009984b0, 0, null, (R, k) => {
    const m = R.m;
    const E = R.sp;
    saveReg(R, u32(E - 4), 'esi');
    let n = m.u32(u32(k + 0x38));
    if ((n | 0) <= 0) return;
    // untested from here
    saveReg(R, u32(E - 8), 'ebx');
    saveReg(R, u32(E - 0xc), 'ebp');
    saveReg(R, u32(E - 0x10), 'edi');
    do {
      const node = m.u32(u32(k + 0x3c));
      m.w32(u32(k + 0x44), node);
      const msg = m.u32(node);
      const id = m.u8(u32(msg + 0x24));
      m.w32(u32(E - 0x14), id);
      const p = u32(withRegs(R, { ebx: msg, esi: k, edi: node, ebp: n },
        () => at(R, u32(E - 0x18), 0x009822a0, null, id)));
      if (p !== 0) {
        withRegs(R, { ebx: msg, esi: k, edi: node, ebp: n },
          () => vat(R, u32(E - 0x20), p, 0x14, msg, m.u8(u32(msg + 0x25)), 0xffffffff));
      }
      if (node === m.u32(u32(k + 0x3c))) m.w32(u32(k + 0x3c), m.u32(u32(node + 4)));
      else m.w32(u32(m.u32(u32(node + 8)) + 4), m.u32(u32(node + 4)));
      if (node === m.u32(u32(k + 0x40))) m.w32(u32(k + 0x40), m.u32(u32(node + 8)));
      else m.w32(u32(m.u32(u32(node + 4)) + 8), m.u32(u32(node + 8)));
      const c = u32(m.u32(u32(k + 0x38)) - 1);
      const cur = m.u32(u32(k + 0x44));
      m.w32(u32(k + 0x38), c);
      if (node === cur) m.w32(u32(k + 0x44), m.u32(u32(cur + 4)));
      const q = m.u32(node);
      if (q !== 0) {
        withRegs(R, { ebx: q, esi: k, edi: node, ebp: n }, () => {
          at(R, u32(E - 0x14), 0x009967b0, q);
          at(R, u32(E - 0x18), 0x009740b0, null, q);
        });
      }
      withRegs(R, { ebx: q, esi: k, edi: node, ebp: n }, () => at(R, u32(E - 0x18), 0x009740b0, null, node));
      n = u32(n - 1);
    } while (n !== 0);
  });

  // ---------------------------------------------------------------------
  // the clock
  // ---------------------------------------------------------------------

  // 0072c490 (thiscall on DATABASE 00d54ec8): `add ecx, 0xd0; jmp
  // 00995d40`: the game's date (this + 0xd0) moves on by one period
  def(0x0072c490, 0, 'u32', (R, t) => u32(R.call(0x00995d40, u32(t + 0xd0))));

  // ---------------------------------------------------------------------
  // GAME slot 3: the game tick
  // ---------------------------------------------------------------------

  // the registry entries 0043f9d0 looks up once (flag bit of 00d4a4c4, the
  // key (a byte address, or a constant), the static it goes to, the SEH
  // state while calling, the return address)
  const ONCE = [
    [0x01, 1, 0x00d4a4c0, 0, 0x0043fa13], [0x02, 0x00d0d30f, 0x00d4a4bc, 1, 0x0043fa52],
    [0x04, 0x00d0d311, 0x00d4a4b8, 2, 0x0043fa8a], [0x08, 0x00d0d312, 0x00d4a4b4, 3, 0x0043fac2],
    [0x10, 0x00d0d310, 0x00d4a4b0, 4, 0x0043faf9], [0x20, 0x00d0d313, 0x00d4a4ac, 5, 0x0043fb36],
    [0x40, 0x00d0d314, 0x00d4a4a8, 6, 0x0043fb73], [0x80, 0x00d0d31f, 0x00d4a4a4, 7, 0x0043fbaf],
    [0x100, 2, 0x00d4a4a0, 8, 0x0043fbe9],
  ];

  // 0043f9d0 (thiscall on GAME; slot 3). Frame: E-4 SEH state, E-8 the
  // handler 00a438be, E-0xc the previous fs:[0]; B = E-0x1d8 after the
  // prologue (ebx, ebp, esi, edi saved at B+0xc, +8, +4, +0); the time
  // message (MESSAGE, 0097f4b0) at B+0x40. Returns 0.
  //   - once: nine registry entries into statics (flags in 00d4a4c4);
  //   - the command countdown +0x17a; at 0 the pending command +0x128
  //     (1 load, 2 save, 3, 4, 5: start a game) is run (untested: save
  //     222's day has none);
  //   - not running (+0xe0 = 0): return; otherwise only every fourth call
  //     goes on (counter 00d4a49c), and not when +0xfc is set or +0xdc <
  //     +0xd4;
  //   - then periods are advanced until the time of day is a multiple of
  //     six hours: each one builds the time message, moves the clock on
  //     (0072c490), sets +0x58, writes the time (00974410), broadcasts
  //     (00982380: first (2, 0), on the first period only, then (0, msg)),
  //     stops the game at the stop date (+0xe8/+0xea/+0xec: 0043ad80(1, 0);
  //     with +0x10a set, +0xf4/+0xf6/+0xf8 and 0043b9d0(0), untested),
  //     checks the autosave date (+0xac/+0xae; untested: Unported) and
  //     destroys the message (0097f180);
  //   - at a six-hour mark (or +0xfc set or +0xe0 cleared) 004373a0.
  def(0x0043f9d0, 0, 'u32', (R, g) => {
    const m = R.m;
    const E = R.sp;
    const Bf = u32(E - 0x1d8);
    const caller = R.regs || {};
    const done = seh(R, E, 0x00a438be);
    saveReg(R, u32(Bf + 0xc), 'ebx');
    saveReg(R, u32(Bf + 8), 'ebp');
    saveReg(R, u32(Bf + 4), 'esi');
    saveReg(R, u32(Bf), 'edi');
    // the registers as the original holds them (null: unknown)
    const keep = (v, b, mask) => (v === undefined || v === null ? null : u32((v & ~mask) | (b & mask)));
    let ebx = caller.ebx, edi = caller.edi;
    const esi = u32(g), ebp = 0xffffffff;
    const regs = () => ({ ebx, esi, edi, ebp });
    // a call with the original's return address written at its esp (the
    // callers' frames above a handler are compared by w2s_steps.js --splice)
    const call = (sp, ret, addr, ecx, ...args) => {
      m.w32(u32(sp), ret);
      return withRegs(R, regs(), () => at(R, u32(sp), addr, ecx, ...args));
    };
    const MSG = u32(Bf + 0x40);
    try {
      for (const [bit, key, out, state, ret] of ONCE) {
        const f = m.u32(0x00d4a4c4);
        if (f & bit) continue;
        // untested from here: save 222's statics are made
        m.w32(0x00d4a4c4, u32(f | bit));
        if (bit === 0x100) edi = u32(f | bit);
        m.w32(u32(E - 4), state);
        const k = key > 0xff ? m.u8(key) : key;
        m.w32(u32(Bf - 4), k);
        m.w32(u32(Bf - 8), ret);
        m.w32(out, u32(withRegs(R, { ebx, esi, edi, ebp: bit === 1 ? caller.ebp : ebp },
          () => at(R, u32(Bf - 8), 0x009824d0, null, k))));
        m.w32(u32(E - 4), 0xffffffff);
      }
      ebx = keep(ebx, 0, 0xff);
      let c = m.u8(u32(g + 0x17a));
      if (c !== 0) { c = (c - 1) & 0xff; m.w8(u32(g + 0x17a), c); }
      if (c === 0) {
        const cmd = i8(m.u8(u32(g + 0x128)));
        // untested: no pending command on save 222's day
        if (cmd === 1) {
          m.w8(u32(g + 0x128), 0);
          for (let k = 1; k <= 4; k++) m.w32(u32(Bf - 4 * k), 0);
          call(Bf - 0x14, 0x0043fc5d, 0x0043bb30, g, 0, 0, 0, 0);
        } else if (cmd === 2) {
          throw new Unported('0043f9d0: the save command (0043fc77, 0043cda0 and its messages) is not ported');
        } else if (cmd === 3 || cmd === 4 || cmd === 5) {
          m.w32(u32(Bf - 4), 0);
          m.w8(u32(g + 0x128), 0);
          if (cmd === 3) call(Bf - 8, 0x0043fd88, 0x00437e70, g, 0);
          else if (cmd === 4) call(Bf - 8, 0x0043fc72, 0x0043f750, g, 0);
          else call(Bf - 8, 0x0043fc42, 0x0043e360, g, 0);
        }
      }
      if (m.u8(u32(g + 0xe0)) === 0) return 0;
      const n = m.i32(0x00d4a49c);
      m.w32(0x00d4a49c, u32(n + 1));
      if (n < 3 && ((n + 1) | 0) > -1) return 0;
      m.w32(0x00d4a49c, 0);
      if (m.u8(u32(g + 0xfc)) !== 0) return 0;
      if (m.i32(u32(g + 0xdc)) < m.i32(u32(g + 0xd4))) return 0;
      let again = false;
      for (;;) {
        if (again) {
          const t = i16(timeOfDay(m));
          if (t % 600 === 0 || m.u8(u32(g + 0xfc)) !== 0 || m.u8(u32(g + 0xe0)) === 0) {
            call(Bf - 4, 0x004402c8, 0x004373a0, g);
            return 0;
          }
        }
        // one period
        m.w32(u32(Bf - 4), 0);
        call(Bf - 8, 0x0043fe54, 0x0097f4b0, MSG, 0);
        m.w32(u32(E - 4), 0xc);
        call(Bf - 4, 0x0043fe69, 0x0072c490, 0x00d54ec8);
        m.w8(u32(g + 0x58), 1);
        const tod = timeOfDay(m);
        m.w32(u32(Bf - 4), tod);
        call(Bf - 8, 0x0043fead, 0x00974410, MSG, tod);
        if (!again) {
          m.w32(u32(Bf - 4), 0); m.w32(u32(Bf - 8), 2);
          call(Bf - 0xc, 0x0043febc, 0x00982380, g, 2, 0);
        }
        m.w32(u32(Bf - 4), MSG); m.w32(u32(Bf - 8), 0);
        call(Bf - 0xc, 0x0043feca, 0x00982380, g, 0, MSG);
        const g10a = m.u8(u32(g + 0x10a));
        let di = m.u16(DAY), dx = m.u16(YEAR);
        const bl = m.u8(PERIOD);
        edi = keep(edi, di, 0xffff);
        ebx = keep(ebx, bl, 0xff);
        // the stop date: +0xe8 day, +0xea year, +0xec period (+0xf4..
        // with +0x10a set); stop when the date has reached it
        const o = g10a === 0 ? 0xe8 : 0xf4;
        const sy = m.u16(u32(g + o + 2)), sd = m.i16(u32(g + o));
        let stop;
        if (sy > dx) stop = false;
        else if (sy < dx) stop = true;
        else if (sd > i16(di)) stop = false;
        else if (sd < i16(di)) stop = true;
        else stop = !(i8(m.u8(u32(g + o + 4))) > i8(bl));
        if (stop) {
          m.w32(u32(Bf - 4), 0);
          if (g10a !== 0) {
            call(Bf - 8, 0x0043ff4b, 0x0043b9d0, g, 0);   // untested
          } else {
            m.w32(u32(Bf - 8), 1);
            call(Bf - 0xc, 0x0043ff54, 0x0043ad80, g, 1, 0);
          }
          di = m.u16(DAY); dx = m.u16(YEAR);
          edi = keep(edi, di, 0xffff);
        }
        // the autosave date (+0xac day, +0xae year) with +9 and +0x167
        // set and +0x10a clear
        if (m.u8(u32(g + 9)) !== 0 && m.u8(u32(g + 0x167)) !== 0 && m.u8(u32(g + 0x10a)) === 0
          && dx === m.u16(u32(g + 0xae)) && di === m.u16(u32(g + 0xac))) {
          throw new Unported('0043f9d0: the autosave (0043ffa3, 0043cda0 and its file names) is not ported');
        }
        ebx = keep(ebx, 1, 0xff);
        m.w32(u32(E - 4), 0xffffffff);
        call(Bf - 4, 0x004402bc, 0x0097f180, MSG);
        again = true;
      }
    } finally {
      done();
    }
  });

  const api = { PORTS: P, SPEC, timeOfDay };
  if (node && module.exports) module.exports = api;
  else root.CMGameDayLp = api;
})(this);
