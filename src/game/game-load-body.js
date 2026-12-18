// W1-N1: GAME:load's own body 0043bb30 (thiscall, four stack arguments:
// folder, file name, first, keep; ret 0x10), ported from cm0304.exe 4.1.5
// by its disassembly; and the oracle's stand-in for the LAN announcement
// 00996260 it calls after the load.
//
// The load-game driver calls 0043bb30 until it returns al = 0: the first
// call (first != 0) keeps the folder and the file name in GAME and reads
// only the database header (00749ae0 with pass 1); the second (first = 0)
// unpacks the save (.cm4), reads the game header and summary, then every
// load step in order (the database, the rule groups, the match event
// configuration and the managers), and sets GAME up afterwards. Each step
// is a call to another leg's port (docs/game-heap.md 6.2, 38).
//
// Frame. The port keeps the original's frame: with E the entry esp and
// B = E - 0xf68 the esp after the prologue, the locals sit at B + the
// original's offsets (the stream objects at B+0xfc, +0x6e4, +0xb20, the
// folders at B+0x14 and +0xa0, the file name at +0xc0, the summary at
// +0x538, the step counter at +0x10, the registry entries at +0x44..+0xbc,
// the by-value argument pointer at +0x20), and every call is made with the
// original's esp: the stack arguments and by-value structures written
// where the original pushes them, the return address below them (`call`
// below). The SEH frame (E-0xc, handler 00a43398, state byte at E-4) is
// linked into fs:[0] as in the original, and the saved registers are
// written from the register shadow R.regs (W1-DS, game-stream.js); the
// callee-saved registers each callee gets are tracked as the original
// holds them (ebx, esi, edi; ebp is GAME).
//
// Paths the load of a save does not take throw Unported (each says which):
// a failed step (the error report from 0043c8e1), no folder given on the
// first call (00436310), a network client (00436be0 non-zero), the
// registry key write (0043cbff with +0x169 set, 009970b0).
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const Rt = node ? require('./game-rt.js') : root.CMGameRt;

  const u32 = v => v >>> 0;
  const i16 = v => (v << 16) >> 16;
  const TEB = 0x0efe0000;
  const low = (v, b) => (v === null || v === undefined ? null : u32((v & ~0xff) | (b & 0xff)));

  // the registry entries looked up in the prologue: key byte address, the
  // esp of the push, the return address, the local the result goes to (0:
  // not kept). Pushes accumulate (cdecl, popped by add esp after 16 and 14).
  const LOOKUPS = [
    [0x00d0d30e, 0x04, 0x0043bba0, 0x80], [0x00d0d30c, 0x08, 0x0043bbb5, 0xac],
    [0x00d0d30d, 0x0c, 0x0043bbca, 0x78], [0x00d0d312, 0x10, 0x0043bbde, 0x48],
    [0x00d0d310, 0x14, 0x0043bbf2, 0x88], [0x00d0d314, 0x18, 0x0043bc07, 0x98],
    [0x00d0d315, 0x1c, 0x0043bc1b, 0], [0x00d0d319, 0x20, 0x0043bc29, 0],
    [0x00d0d316, 0x24, 0x0043bc37, 0xb0], [0x00d0d318, 0x28, 0x0043bc4b, 0xb8],
    [0x00d0d317, 0x2c, 0x0043bc60, 0x5c], [0x00d0d31a, 0x30, 0x0043bc75, 0x64],
    [0x00d0d30a, 0x34, 0x0043bc89, 0x94], [0x00d0d31c, 0x38, 0x0043bc9e, 0x6c],
    [0x00d0d31d, 0x3c, 0x0043bcb3, 0x9c], [0x00d0d31e, 0x40, 0x0043bcc7, 0x74],
    [0x00d0d31f, 0x04, 0x0043bcdc, 0xb4], [0x00d0d325, 0x08, 0x0043bcf1, 0x4c],
    [0x00d0d320, 0x0c, 0x0043bd02, 0x7c], [0x00d0d311, 0x10, 0x0043bd17, 0x44],
    [0x00d0d323, 0x14, 0x0043bd29, 0x84], [0x00d0d324, 0x18, 0x0043bd3d, 0xbc],
    [0x00d0d30f, 0x1c, 0x0043bd52, 0x90], [0x00d0d326, 0x20, 0x0043bd67, 0x8c],
    [0x00d0d32d, 0x24, 0x0043bd7b, 0x70], [0x00d0d327, 0x28, 0x0043bd90, 0x58],
    [0x00d0d328, 0x2c, 0x0043bda5, 0x60], [0x00d0d313, 0x30, 0x0043bdb9, 0x68],
    [0x00d0d329, 0x34, 0x0043bdce, 0x50], [0x00d0d32b, 0x38, 0x0043bde3, 0x54],
  ];

  // The manager load steps after the match event configuration, in order:
  // call address, callee, the local holding the manager (ecx), whether the
  // [GAME+8] flag is normalised after the step's report (00437ba0), and the
  // recovery on failure (null: the error path). The callee gets the save
  // folder (B+0x14) pushed at B-4; 00437ba0 follows at the next call.
  //   0043c52b 00606530 runs first, without arguments, before 006b4980.
  const STEPS = [
    [0x0043c3de, 0x006071b0, 0x78, 0x0043c3ed, true],
    [0x0043c416, 0x0064f630, 0x80, 0x0043c425, true],
    [0x0043c449, 0x006d5600, 'edi', 0x0043c462, true, 'transfer'],
    [0x0043c48b, 0x006963a0, 0x88, 0x0043c49a, true],
    [0x0043c4c3, 0x005da650, 0x90, 0x0043c4d2, true],
    [0x0043c4fb, 0x006126b0, 0x98, 0x0043c50a, true],
    [0x0043c53c, 0x006b4980, 0xb8, 0x0043c54b, true, 'before'],
    [0x0043c571, 0x006a88d0, 0x5c, 0x0043c580, true],
    [0x0043c5a9, 0x005e1d40, 0x94, 0x0043c5b8, true],
    [0x0043c5de, 0x0066d250, 0x64, 0x0043c5ed, true],
    [0x0043c616, 0x006df250, 0xb0, 0x0043c625, true],
    [0x0043c64b, 0x005ecfa0, 0x6c, 0x0043c65a, true],
    [0x0043c683, 0x00610d40, 0x9c, 0x0043c692, true],
    [0x0043c6b8, 0x00674d30, 0x74, 0x0043c6c7, true],
    [0x0043c6f2, 0x006bf870, 0xb4, 0x0043c712, true, 'training'],
    [0x0043c738, 0x005d7d50, 0x7c, 0x0043c747, true],
    [0x0043c76d, 0x005d5550, 0x4c, 0x0043c77c, true],
    [0x0043c7a5, 0x006508f0, 0x84, 0x0043c7b4, true],
    [0x0043c7dd, 0x005eb600, 0xbc, 0x0043c7ec, false],
    [0x0043c80a, 0x006578a0, 0x8c, 0x0043c819, false],
    [0x0043c834, 0x006a5920, 0x50, 0x0043c843, false],
    [0x0043c85e, 0x00653810, 0x58, 0x0043c869, false],
    [0x0043c884, 0x005e00e0, 0x60, 0x0043c88f, false],
    [0x0043c8aa, 0x005e9270, 0x68, 0x0043c8b5, false],
    [0x0043c8d4, 0x0061d240, 0x70, 0x0043ca9e, false],
  ];

  // 0043bb30: GAME:load (see the head of this file)
  function loadGame(R, g, folder, name, first, keep) {
    const m = R.m;
    const E = u32(R.sp), B = u32(E - 0xf68);
    first &= 0xff;
    const caller = R.regs || {};
    const known = v => (v === undefined ? null : v);
    let ebx = known(caller.ebx), esi = known(caller.esi), edi = known(caller.edi);
    const ebp = u32(g);
    let last = 0;                                   // eax of the last call (al set on return)
    // a call with esp at `sp` after the pushes: `push` (stack words from
    // sp up, undefined: not written) and the return address at sp - 4; the
    // callee runs with R.sp = sp - 4 and the tracked registers
    const call = (sp, ret, addr, ecx, args, push = args) => {
      sp = u32(sp);
      for (let i = 0; i < push.length; i++) if (push[i] !== undefined) m.w32(u32(sp + 4 * i), push[i]);
      m.w32(u32(sp - 4), ret);
      const s = R.sp, old = R.regs;
      R.sp = u32(sp - 4);
      R.regs = { ebx, ebp, esi, edi };
      try { last = R.call(addr, ecx, ...args); return last; } finally { R.sp = s; R.regs = old; }
    };
    const vcall = (sp, ret, obj, slot, args) => {
      sp = u32(sp);
      for (let i = 0; i < args.length; i++) m.w32(u32(sp + 4 * i), args[i]);
      m.w32(u32(sp - 4), ret);
      const s = R.sp, old = R.regs;
      R.sp = u32(sp - 4);
      R.regs = { ebx, ebp, esi, edi };
      try { last = R.vcall(obj, slot, ...args); return last; } finally { R.sp = s; R.regs = old; }
    };
    const state = n => m.w8(u32(E - 4), n);
    const loc = o => u32(B + o);
    const count = () => m.w32(loc(0x10), u32(m.u32(loc(0x10)) + 1));
    const flag8 = () => { if (m.u8(ebp + 8) !== 0) m.w8(ebp + 8, 1); };
    const failed = at => { throw new Rt.Unported(`0043bb30: a load step failed (${at}): the error path 0043c8e1`); };
    const FOLDER = loc(0x14);

    // prologue: SEH frame, saved registers
    m.w32(u32(E - 4), 0xffffffff);
    m.w32(u32(E - 8), 0x00a43398);
    m.w32(u32(E - 0xc), m.u32(TEB));
    m.w32(TEB, u32(E - 0xc));
    const save = (a, v) => { if (v !== null) m.w32(a, v); };
    save(loc(0xc), ebx); save(loc(8), known(caller.ebp)); save(loc(4), esi); save(B, edi);
    try {
      call(B, 0x0043bb5d, 0x00401110, loc(0xb20), []);
      esi = 0;
      m.w32(u32(E - 4), 0);
      call(B, 0x0043bb72, 0x00401110, loc(0x6e4), []);
      state(1);
      call(B - 4, 0x0043bb8b, 0x009800e0, loc(0xa0), [0x00eee4e0]);
      state(2);
      for (const [key, push, ret, slot] of LOOKUPS) {
        const v = call(B - push, ret, 0x009824d0, 0, [m.u8(key)]);
        if (slot) m.w32(loc(slot), v);
        if (key === 0x00d0d312) edi = u32(v);
      }
      call(B, 0x0043bdf6, 0x00401110, loc(0xfc), []);
      state(3);
      call(B - 4, 0x0043be0c, 0x009800e0, FOLDER, [0x00eee4e0]);
      state(4);
      m.w32(loc(0x10), 0);
      call(B, 0x0043be24, 0x00436990, loc(0x538), []);
      ebx = low(ebx, first);
      state(5);

      if (first !== 0) {
        // 0043be3a: keep the folder and the file name
        flag8();
        esi = u32(folder);
        m.w8(ebp + 0xa4, keep & 0xff);
        if (u32(folder) === 0) throw new Rt.Unported('0043bb30: the first call without a folder (00436310)');
        if ((keep & 0xff) !== 0) {
          call(B - 4, 0x0043be8c, 0x0097f770, u32(ebp + 0x5c), [u32(ebp + 0x11c)]);
          call(B - 4, 0x0043be98, 0x00981660, u32(ebp + 0x68), [u32(ebp + 0x1c)]);
        }
        call(B - 4, 0x0043bea4, 0x0097f770, u32(ebp + 0x11c), [u32(folder)]);
        call(B - 4, 0x0043beb4, 0x00981660, u32(ebp + 0x1c), [u32(name)]);
      } else {
        // 0043beb9: unpack the save into the save folder
        flag8();
        call(B, 0x0043beca, 0x00981eb0, FOLDER, []);
        call(B - 8, 0x0043beda, 0x0097f9e0, FOLDER, [0x00d4a51c, 1]);
        call(B, 0x0043bee3, 0x007caf60, loc(0x34), []);
        state(6);
        const c = m.u8(ebp + 0xa4) !== 0 ? 0x00d4a658 : 0x00d4a6a4;
        const ft = u32(B - 0x10), fn = u32(B - 0x4c);
        m.w32(ft, 0x00ab534c); m.w32(ft, 0x00ab60ac);
        m.w32(ft + 4, m.u32(c + 4)); m.w32(ft + 8, m.u32(c + 8)); m.w16(ft + 0xc, m.u16(c + 0xc));
        m.w32(loc(0x20), ft);
        m.w32(fn, 0x00ab534c); m.w32(fn, 0x00add63c);
        for (let i = 0; i < 0x36; i += 2) m.w16(u32(fn + 4 + i), m.u16(u32(ebp + 0x20 + i)));
        edi = u32(fn + 4 + 0x36);
        esi = u32(ebp + 0x11c);
        m.w32(loc(0x20), fn);
        call(B - 0x54, 0x0043bf68, 0x0099b730, loc(0x34), [FOLDER, esi, fn, ft], [FOLDER, esi]);
        call(B, 0x0043bf6f, 0x00437ba0, ebp, []);
        if (m.u8(ebp + 0xa4) !== 0) {
          call(B - 4, 0x0043bf84, 0x0097f770, esi, [u32(ebp + 0x5c)]);
          call(B - 4, 0x0043bf90, 0x00981660, u32(ebp + 0x1c), [u32(ebp + 0x68)]);
        }
        state(5);
        call(B, 0x0043bfa1, 0x0099b4d0, loc(0x34), []);
        edi = m.u32(loc(0x48));
      }

      // 0043bfa5: delete the temporary files, move the unpacked ones into
      // the save folder, reset every manager
      count();
      if (first === 0) {
        esi = 0;
        const lst = loc(0x24), ft = loc(0x34);
        m.w32(lst + 4, 0); m.w32(lst + 8, 0); m.w32(lst + 0xc, 0); m.w32(lst, 0x00adda04);
        ebx = low(ebx, 7);
        state(7);
        call(B - 4, 0x0043bfdd, 0x0043ac70, ebp, [0]);
        edi = 0x00ab60ac;
        const types = [[0x00ab6258, 0x0043bff4, 0x0043c012, 8], [0x00adda88, 0x0043c024, 0x0043c042, 9],
          [0x00adb99c, 0x0043c054, 0x0043c072, 0xa]];
        for (const [t, r1, r2, s] of types) {
          m.w32(ft, edi);
          call(B - 4, r1, 0x00401090, ft, [t]);
          state(s);
          call(B - 0x10, r2, 0x00980200, FOLDER, [ft, lst, 1, 0]);
        }
        state(7);
        for (let i = 0; i < m.i32(lst + 8); i++) {
          esi = i;
          const e = u32(vcall(B - 4, 0x0043c08c, lst, 0x24, [i]));
          const t = u32(B - 0x14);
          m.w32(u32(B - 4), loc(0xa0));
          m.w32(t, 0x00ab534c); m.w32(t, 0x00ab60ac);
          m.w32(t + 4, m.u32(e + 4)); m.w32(t + 8, m.u32(e + 8));
          m.w32(loc(0x20), t);
          m.w16(t + 0xc, m.u16(e + 0xc));
          ebx = m.u32(e + 8);
          edi = u32((u32(e + 4) & 0xffff0000) | m.u16(e + 0xc));
          call(B - 0x20, 0x0043c0d0, 0x00980740, FOLDER, [u32(e + 0x10), e, u32(e + 0x10), t, loc(0xa0)],
            [u32(e + 0x10), e, u32(e + 0x10)]);
          esi = i + 1;
        }
        call(B, 0x0043c0e0, 0x004364a0, ebp, []);
        call(B, 0x0043c0e7, 0x00437ba0, ebp, []);
        flag8();
        state(5);
        call(B, 0x0043c103, 0x0043ab80, lst, []);
        ebx = low(ebx, first);
        edi = m.u32(loc(0x48));
      }

      // 0043c10e: the game header (+0x145 .. +0x119) and the summary
      count();
      if (first === 0) {
        const s = loc(0xfc), fname = loc(0xc0), ft = u32(B - 0x1c);
        const openFile = (text, r1, r2, r3, st) => {
          call(B - 4, r1, 0x00981770, fname, [text]);
          m.w32(u32(B - 4), 0); m.w32(u32(B - 8), 0); m.w32(u32(B - 0xc), 3);
          m.w32(ft, 0x00ab534c);
          m.w32(loc(0x20), ft);
          state(st);
          m.w32(ft, 0x00ab60ac);
          call(B - 0x20, r2, 0x00401090, ft, [0x00adda74]);
          const ok = call(B - 0x24, r3, 0x009750a0, s, [FOLDER, fname, ft, 3, 0, 0], [FOLDER, fname]) & 0xff;
          state(5);
          return ok;
        };
        if (!openFile(0x00adda7c, 0x0043c130, 0x0043c15d, 0x0043c176, 0xb)) failed('0043c185');
        call(B - 4, 0x0043c19e, 0x009741a0, s, [u32(ebp + 0x145)]);
        call(B - 4, 0x0043c1b1, 0x009741a0, s, [u32(ebp + 0x166)]);
        call(B - 4, 0x0043c1c1, 0x009741a0, s, [u32(ebp + 0xa)]);
        call(B - 4, 0x0043c1d1, 0x009741a0, s, [u32(ebp + 0xb)]);
        vcall(B - 4, 0x0043c1e2, u32(ebp + 0xc), 0x10, [s]);
        esi = u32(ebp + 0x18);
        call(B - 4, 0x0043c1f2, 0x00974210, s, [esi]);
        call(B - 4, 0x0043c205, 0x00974210, s, [u32(ebp + 0x100)]);
        call(B - 4, 0x0043c218, 0x009741a0, s, [u32(ebp + 0x10d)]);
        if (m.u16(loc(0x526)) >= 2) call(B - 4, 0x0043c233, 0x00974210, s, [u32(ebp + 0x14)]);
        call(B - 4, 0x0043c246, 0x009741a0, s, [u32(ebp + 0x119)]);
        call(B, 0x0043c252, 0x00975390, s, []);
        esi = m.u32(esi);
        const rnd = u32(call(B, 0x0043c259, 0x006dc560, 0, []));
        const seed = u32(B - 0xc);
        m.w32(seed, 0x00ab534c); m.w32(seed, 0x00add728); m.w32(seed + 4, esi); m.w32(seed + 8, esi);
        m.w32(loc(0x20), seed);
        call(B - 0xc, 0x0043c27c, 0x00982980, u32(rnd + 0x1c), [0x00add728, esi, esi], []);
        call(B, 0x0043c288, 0x00435110, loc(0x538), []);
        if (openFile(0x00adda60, 0x0043c299, 0x0043c2c6, 0x0043c2df, 0xc)) {
          call(B - 4, 0x0043c2ff, 0x00435ec0, loc(0x538), [s]);
          call(B, 0x0043c30b, 0x00975390, s, []);
        }
        call(B, 0x0043c312, 0x00437ba0, ebp, []);
        flag8();
      }

      // 0043c31d: the database (00749ae0: pass 1 reads the header only)
      count();
      const b145 = m.u8(ebp + 0x145);
      if (first !== 0) {
        call(B - 0x14, 0x0043ca97, 0x00749ae0, 0x00d54ec8, [FOLDER, 1, b145, loc(0x10), 0]);
      } else {
        if (!(call(B - 0x14, 0x0043c352, 0x00749ae0, 0x00d54ec8, [FOLDER, 0, b145, loc(0x10), 0x00437c70]) & 0xff)) {
          failed('0043c354');
        }
        flag8();
        if (m.u8(ebp + 0x145) === 0) call(B, 0x0043c379, 0x0072c470, 0x00d54ec8, []);
        if (!(call(B - 4, 0x0043c38a, 0x007b0e80, m.u32(loc(0xac)), [FOLDER]) & 0xff)) failed('0043c38c');
        call(B, 0x0043c399, 0x00437ba0, ebp, []);
        flag8();
      }
      // 0043c3a4: the match event configuration, then the managers
      count();
      if (first === 0) {
        call(B, 0x0043c3b6, 0x008ef950, 0, []);
        call(B, 0x0043c3bd, 0x00437ba0, ebp, []);
        flag8();
      }
      for (const [site, fn, slot, rep, norm, extra] of STEPS) {
        count();
        if (first !== 0) continue;
        if (extra === 'before') call(B, 0x0043c530, 0x00606530, m.u32(loc(0x54)), []);
        if (extra === 'training') esi = m.u32(loc(0xb4));
        const mgr = slot === 'edi' ? edi : m.u32(loc(slot));
        const ok = call(B - 4, site + 5, fn, mgr, [FOLDER]) & 0xff;
        if (!ok) {
          if (extra === 'transfer') {
            call(B, 0x0043c459, 0x006cbac0, mgr, []);
            vcall(B, 0x0043c460, mgr, 4, []);
          } else if (extra === 'training') {
            call(B, 0x0043c702, 0x006b6130, mgr, []);
            vcall(B, 0x0043c709, mgr, 4, []);
            call(B, 0x0043c710, 0x006bf800, mgr, []);
          } else failed(site.toString(16));
        }
        call(B, rep + 5, 0x00437ba0, ebp, []);
        if (norm) flag8();
      }

      // 0043caa3
      count();
      if (first !== 0) {
        const str = loc(0x24);
        call(B - 4, 0x0043cabe, 0x0097cd70, str, [0x00ab6849]);
        state(0xd);
        call(B - 0x10, 0x0043cadc, 0x00437d30, ebp, [6, str, 0, u32(i16(m.u32(loc(0x10))))]);
        state(5);
        call(B, 0x0043caed, 0x0097acb0, str, []);
        m.w8(ebp + 0x128, 1);
        m.w8(ebp + 0x17a, 5);
        frees([0x0043cc95, 0x0043cca6, 0x0043ccba, 0x0043ccce, 0x0043cce2, 0x0043ccf9]);
        return u32((last & ~0xff) | 1);
      }
      // 0043cb00: GAME set up after the load
      const r0 = u32(call(B - 4, 0x0043cb07, 0x009824d0, 0, [0]));
      edi = r0 !== 0 ? u32(r0 - 0x1c) : 0;
      esi = u32(call(B - 4, 0x0043cb1c, 0x009824d0, 0, [2]));
      m.w8(ebp + 9, 1);
      m.w8(0x00d54fb0, 1);
      call(B, 0x0043cb33, 0x00436750, ebp, []);
      m.w32(ebp + 0xb0, m.u32(loc(0x6dc)));
      const t = u32(call(B, 0x0043cb45, 0x00994c90, 0, []));
      m.w32(ebp + 0xb4, Math.floor(t / 1000));
      call(B - 4, 0x0043cb63, 0x00435340, ebp, [0x00d54f98]);
      m.w8(ebp + 0xc0, 0);
      call(B, 0x0043cb73, 0x0061c970, m.u32(loc(0x44)), []);
      call(B, 0x0043cb7c, 0x00981eb0, FOLDER, []);
      call(B - 4, 0x0043cb85, 0x00996260, edi, [0]);
      if (call(B - 4, 0x0043cb8e, 0x00436be0, esi, [0]) !== 0) throw new Rt.Unported('0043bb30: a network client (0043cb92)');
      call(B, 0x0043cba9, 0x00437c90, ebp, []);
      const str = loc(0x24);
      const v = u32(call(B - 4, 0x0043cbb6, 0x0097ce90, str, [u32(ebp + 0x1c)]));
      state(0xe);
      call(B - 0xc, 0x0043cbce, 0x00994f90, 0, [0x00d4a634, 0x00d4a5d0, v]);
      state(5);
      call(B, 0x0043cbe2, 0x0097acb0, str, []);
      call(B - 8, 0x0043cbf7, 0x0097fa80, u32(ebp + 0x11c), [0x00d4a634, 0x00d4a87c]);
      if (m.u8(ebp + 0x169) !== 0) throw new Rt.Unported('0043bb30: the registry key with +0x169 set (009970b0)');
      if (call(B - 4, 0x0043cc68, 0x00436be0, esi, [0]) !== 0) throw new Rt.Unported('0043bb30: a network client (0043cc70)');
      m.w8(ebp + 0x128, 0);
      frees([0x0043cd1b, 0x0043cd2c, 0x0043cd40, 0x0043cd54, 0x0043cd68, 0x0043cd7f]);
      return u32(last & ~0xff);
    } finally {
      m.w32(TEB, m.u32(u32(E - 0xc)));
    }

    // the destructors at the end (0043cc81 / 0043cd07), state 4 down to -1
    function frees(rets) {
      state(4);
      call(B, rets[0], 0x00436a40, loc(0x538), []);
      state(3);
      call(B, rets[1], 0x0097f700, FOLDER, []);
      state(2);
      call(B, rets[2], 0x00401170, loc(0xfc), []);
      state(1);
      call(B, rets[3], 0x0097f700, loc(0xa0), []);
      state(0);
      call(B, rets[4], 0x00401170, loc(0x6e4), []);
      m.w32(u32(E - 4), 0xffffffff);
      call(B, rets[5], 0x00401170, loc(0xb20), []);
    }
  }

  // 00996260 (KERNEL: announce the game on the LAN) is not run by the
  // oracle either (tools/game-oracle/gamevm.py SKIP: the kernel object is
  // not built there): it returns 0 and pops its one argument, nothing else.
  function lanSkip() { return 0; }

  const PORTS = {
    0x0043bb30: (R, g, folder, name, first, keep) => loadGame(R, g, folder, name, first, keep),
    0x00996260: () => lanSkip(),
  };

  const api = { PORTS, LOOKUPS, STEPS };
  if (node && module.exports) module.exports = api;
  else root.CMGameLoadBody = api;
})(this);
