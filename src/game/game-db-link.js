// W1-E: one place that registers every port the database load needs on a
// W1-D runtime (game-rt.js): W1-D's streams, files and small helpers (game-util.js), W1-C's text (its
// ports have the shape (m, ecx, args, ctx); adapted here), and leg E's.
//
// The text adapter: W1-C's RAW_STRING read and write take their stream
// functions as `io` (game-text.js); here they go through the runtime, so
// whatever is registered for those addresses (a port or a stand-in) runs.
// RAW_STRING read (0097f010) keeps a 0x808-byte buffer in its frame; it
// gets one on the runtime's stack.
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const req = (n, g) => node ? require(n) : root[g];
  const Stream = req('./game-stream.js', 'CMGameStream');
  const Files = req('./game-files.js', 'CMGameFiles');
  const Util = req('./game-util.js', 'CMGameUtil');
  const Text = req('./game-text.js', 'CMGameText');
  const SA = req('../core/string-alloc.js', 'CMStringAlloc');
  const Pool = req('./game-db-pool.js', 'CMGameDbPool');
  const Table = req('./game-db-table.js', 'CMGameDbTable');
  const Small = req('./game-db-small.js', 'CMGameDbSmall');
  const Clear = req('./game-db-clear.js', 'CMGameDbClear');
  const Head = req('./game-db-head.js', 'CMGameDbHead');
  const Crt = req('./game-db-crt.js', 'CMGameDbCrt');
  // W1-F (leg F, game-db-club.js / game-db-geo.js) and the one W1-D2 helper
  // they call (the vector constructor 00a400ac, game-load.js); optional so
  // that a page without them still loads
  const Club = req('./game-db-club.js', 'CMGameDbClub');
  const Geo = req('./game-db-geo.js', 'CMGameDbGeo');
  const Load = req('./game-load.js', 'CMGameLoad');
  // W1-H (leg H, game-db-team.js / game-db-people.js); optional as well
  const Team = req('./game-db-team.js', 'CMGameDbTeam');
  const People = req('./game-db-people.js', 'CMGameDbPeople');
  // W1-I (leg I, game-db-lang.js); optional as well
  const Lang = req('./game-db-lang.js', 'CMGameDbLang');
  // W1-G (leg G, game-db-names.js: the person-name tables) and W1-E4 (leg
  // E, game-db-main.js: the database load 00749ae0 itself and its link
  // pass); optional as well
  const Names = req('./game-db-names.js', 'CMGameDbNames');
  const Main = req('./game-db-main.js', 'CMGameDbMain');

  const IO = [0x00974210, 0x009741b0, 0x00974440, 0x00974410];

  // 0097f010's frame (W1-DS; docs/game-heap.md 37), E its entry esp:
  // ebp saved at E - 0x810, the length at E - 0x808, the extra unit at
  // E - 0x804, the units at E - 0x800 (0x400 at a time); the bytes it does
  // not write keep what the stack held (no 0xcd fill: later frames copy
  // some of them into the heap). Its reads are made where the original
  // makes them, with their pushed argument and return address:
  //   the length (00974210) at E - 0x818, return 0097f02a;
  //   then ebx, esi, edi saved at E - 0x814 .. E - 0x81c, and 0097b030's
  //   push (0) and return address 0097f045;
  //   each unit (009741b0) at E - 0x824, return 0097f0ed, with ebx = its
  //   address, esi = the chunk's size, edi = its index; after a chunk,
  //   0097b290's pushes (size, buffer) and return address 0097f107;
  //   the extra unit (009741b0) at E - 0x824, return 0097f06d;
  //   then, when the text goes to the interned pool, 0047b040's pushes
  //   and return address 0097f0a4, and 0097aa40's push and 0097f0b0.
  // The registers the caller holds come from the register shadow R.regs.
  const POOLS = 0x00d4bd1c, INTERN = 0x00eedc68;
  function textRead(R, f, ecx, args) {
    const m = R.m, E = R.sp, s = ecx >>> 0;
    const LEN = (E - 0x808) >>> 0, ONE = (E - 0x804) >>> 0, BUF = (E - 0x800) >>> 0;
    const regs = R.regs || {};
    const save = (a, r) => { const v = regs[r]; if (v !== undefined && v !== null) m.w32(a >>> 0, v); };
    const at = (sp, ret, k, st, x, rg) => {
      const o = R.sp, oldRegs = R.regs;
      sp >>>= 0;
      m.w32(sp + 4, x); m.w32(sp, ret);
      R.sp = sp;
      if (rg) R.regs = Object.assign({}, oldRegs, rg);
      try { return R.call(k, st, x); } finally { R.sp = o; R.regs = oldRegs; }
    };
    let chunk = 0, i = 0, total = 0, left = 0;
    const io = {};
    io[0x00974210] = (mm, st, x) => {
      const r = at(E - 0x818, 0x0097f02a, 0x00974210, st, x);
      if (r & 0xff) {
        save(E - 0x814, 'ebx'); save(E - 0x818, 'esi'); save(E - 0x81c, 'edi');
        m.w32((E - 0x820) >>> 0, 0); m.w32((E - 0x824) >>> 0, 0x0097f045);
        total = left = m.i32(LEN);
      }
      return r;
    };
    // after a chunk of `chunk` units: 0097b290's pushes
    const flush = () => {
      if (!chunk) return;
      m.w32((E - 0x820) >>> 0, chunk); m.w32((E - 0x824) >>> 0, BUF); m.w32((E - 0x828) >>> 0, 0x0097f107);
    };
    io[0x009741b0] = (mm, st, x) => {
      x >>>= 0;
      if (x === ONE) {
        flush();
        const rg = total > 0 ? { esi: chunk, edi: chunk, ebx: (BUF + 2 * chunk) >>> 0 } : { esi: total >>> 0 };
        const r = at(E - 0x824, 0x0097f06d, 0x009741b0, st, x, rg);
        if (r & 0xff) {
          const n = m.u32(s + 4);
          const p = m.u32((m.u32(POOLS) + 4 * m.u16(n + 2)) >>> 0);
          if (m.u8(p + 0xc) === 0) {
            m.w32((E - 0x820) >>> 0, (m.u16(n + 4) + 1) >>> 0); m.w32((E - 0x824) >>> 0, m.u32(INTERN));
            m.w32((E - 0x828) >>> 0, 0x0097f0a4);
            m.w32((E - 0x820) >>> 0, n); m.w32((E - 0x824) >>> 0, 0x0097f0b0);
          }
        }
        return r;
      }
      if (x === BUF) { flush(); i = 0; } else i++;
      if (i === 0) {
        chunk = left > 0x400 ? 0x400 : left;
        left -= chunk;
      }
      return at(E - 0x824, 0x0097f0ed, 0x009741b0, st, x, { esi: chunk, edi: i, ebx: x });
    };
    for (const k of [0x00974440, 0x00974410]) io[k] = (mm, st, x) => R.call(k, st, x);
    try {
      R.sp = (E - 0x828) >>> 0;
      return f(m, ecx, args, { io, frame: E });
    } finally { R.sp = E; }
  }

  // The frame writers read memory the original's frames hold or the
  // original read anyway, but not always in the original's order or on
  // its path; they read without going through m.u8 / m.u32 (which the
  // read checks watch), so the port reads no more than the original.
  function pk(m, a, n) {
    a >>>= 0;
    if (typeof m.read !== 'function') { let v = 0; for (let k = n - 1; k >= 0; k--) v = v * 256 + m.u8(a + k); return v; }
    const b = m.read(a, n); let v = 0;
    for (let k = n - 1; k >= 0; k--) v = v * 256 + b[k];
    return v >>> 0;
  }
  const pk8 = (m, a) => pk(m, a, 1), pk16 = (m, a) => pk(m, a, 2), pk32 = (m, a) => pk(m, a, 4);
  // Text copy-on-write frames (W1-DS; docs/game-heap.md 37). W1-C's text
  // ports are the effect only; the J1 settings step's 00806a10 later copies
  // a byte the original's text allocator left (the registers 009c6560
  // saves, under 004b1710 under 0097b4b0 / 0097b290). These write, after
  // the effect, the frames of those calls, E the entry esp, in the order
  // the original makes them; frames below the calls named are not written.
  const TEB = 0x0efe0000;
  // a text node's state before the call
  function nodeState(m, node) {
    node >>>= 0;
    const pool = pk32(m, (pk32(m, POOLS) + 4 * pk16(m, node + 2)) >>> 0);
    return { node, cnt: pk16(m, node), len: pk16(m, node + 4), cap: pk16(m, node + 6), buf: pk32(m, node + 8),
      locked: pk8(m, (pool + 0xc) >>> 0) !== 0 };
  }
  // 004b1710 (node made writable for n units) entered at E with the
  // registers rg; r its result. SEH frame (-1, 00a4e47b, the old fs:[0]);
  // ebx, esi, edi saved; then by path:
  //   shared (count not 1): 00480da0 with 0x14 (return 004b17d7); 0047aff0
  //   (return 004b17f7) with the old text, the shorter length, n + 1: it
  //   saves ebx, esi, edi, pushes the new node's +6, +8, the length, the
  //   text, n + 1, calls the allocator's vf +0x10 (return 0047b024:
  //   009c6560 saves ebx = the old text, ebp, esi = the new node, edi = the
  //   length), then pushes the new node for vf +0x24 (return 0047b02c);
  //   in place (count 1, room, pool not locked): the pool's vf +0x1c with
  //   the node (return 004b1769);
  //   else 0047b040 with the pool object and n + 1 (return 004b1796, or
  //   004b17ba past 0x800 units).
  function writableAt(m, E, st, n, rg, r) {
    const w = (o, v) => m.w32((E - o) >>> 0, v >>> 0);
    const sv = (o, v) => { if (v !== undefined && v !== null) w(o, v); };
    let fs = null;
    try { fs = pk32(m, TEB); } catch (e) { /* no thread block */ }
    const n1 = (n + 1) >>> 0, short = st.len > (n >>> 0) ? (n >>> 0) : st.len;
    w(4, 0xffffffff); w(8, 0x00a4e47b); if (fs !== null) w(0xc, fs);
    sv(0x10, rg.ebx); sv(0x14, rg.esi); sv(0x18, rg.edi);
    if (st.cnt !== 1) {
      w(4, 0);
      w(0x1c, 0x14); w(0x20, 0x004b17d7);
      w(0x1c, n1); w(0x20, short); w(0x24, st.buf); w(0x28, 0x004b17f7);
      const Z = 0x28, obj = r >>> 0;
      w(Z + 4, short); w(Z + 8, st.node); w(Z + 0xc, n1);
      w(Z + 0x10, obj + 6); w(Z + 0x14, obj + 8); w(Z + 0x18, short); w(Z + 0x1c, st.buf); w(Z + 0x20, n1);
      w(Z + 0x24, 0x0047b024);
      const W = Z + 0x24;
      w(W + 4, st.buf); sv(W + 8, rg.ebp); w(W + 0xc, obj); w(W + 0x10, short);
      // the small-text pool's 009c6560 then copies: the length, the old and
      // the new text pushed for 0047a710 (return 009c65c0), which saves esi
      // (= the pool)
      if (n1 <= 0x800) {
        const pool = pk32(m, 0x00d4bd14);
        if (pk32(m, pk32(m, pool) + 0x10) === 0x009c6560) {
          w(W + 0x14, short); w(W + 0x18, st.buf); w(W + 0x1c, pk32(m, obj + 8)); w(W + 0x20, 0x009c65c0); w(W + 0x24, pool);
        }
      }
      w(Z + 0x14, obj); w(Z + 0x18, 0x0047b02c);
    } else if (n1 <= st.cap && !st.locked) {
      w(0x1c, st.node); w(0x20, 0x004b1769);
    } else {
      w(0x1c, n1);
      if (n1 > 0x800) { w(0x20, pk32(m, 0x00d4bd18)); w(0x24, 0x004b17ba); } else { w(0x20, pk32(m, 0x00d4bd14)); w(0x24, 0x004b1796); }
    }
  }
  // 0097b4b0 (set the text from src, len units) / 0097b290 (append n units
  // from src), entered at E with the registers regs, st the node's state
  // before, r the result: save the caller's registers, call 004b1710 at
  // E - 0x18, then copy (0097b4b0: 009797b0 from outside the buffer, else
  // 0047a710; 0097b290: 0047a710, then the pool's vf +8).
  function textCallAt(m, E, addr, regs, st, src, n, r) {
    const w = (o, v) => m.w32((E - o) >>> 0, v >>> 0);
    const sv = (o, v) => { if (v !== undefined && v !== null) w(o, v); };
    src >>>= 0; n >>>= 0;
    const off = ((src - st.buf) | 0) >> 1, inside = (off >>> 0) < st.cap;
    if (addr === 0x0097b4b0) {
      sv(4, regs.esi); sv(8, regs.edi);
      if (n === 0) return;
      sv(0xc, regs.ebx); sv(0x10, regs.ebp);
      const k = inside ? st.len : n;
      w(0x14, k); w(0x18, inside ? 0x0097b4df : 0x0097b511);
      writableAt(m, (E - 0x18) >>> 0, st, k, { ebx: src, ebp: off >>> 0, esi: st.node, edi: n }, r);
      const nb = pk32(m, (r >>> 0) + 8);
      if (inside) {
        w(0x14, n); w(0x18, (nb + 2 * off) >>> 0); w(0x1c, nb); w(0x20, 0x0097b4f1); w(0x24, st.node);
      } else {
        w(0x14, n); w(0x18, src); w(0x1c, nb); w(0x20, 0x0097b51e);
      }
      return;
    }
    sv(4, regs.ebx); sv(8, regs.ebp); sv(0xc, regs.esi); sv(0x10, regs.edi);
    const k = (st.len + n) >>> 0;
    w(0x14, k); w(0x18, inside ? 0x0097b2bd : 0x0097b312);
    writableAt(m, (E - 0x18) >>> 0, st, k,
      inside ? { ebx: n, ebp: off >>> 0, esi: st.node, edi: st.buf } : { ebx: src, ebp: off >>> 0, esi: st.node, edi: n }, r);
    const nb = pk32(m, (r >>> 0) + 8);
    w(0x14, n); w(0x18, inside ? (pk32(m, st.node + 8) + 2 * off) >>> 0 : src); w(0x1c, (nb + 2 * st.len) >>> 0);
    w(0x20, inside ? 0x0097b2db : 0x0097b326); w(0x24, inside ? st.node : r);
    w(0x14, inside ? 0x0097b2f7 : 0x0097b33f);
  }
  // 0097cbb0 (a STRING s set from a C string), entered at E: ebx, esi saved;
  // "-" alone (s not the shared one): 0097ab00 with 00eedc54 (return
  // 0097cbd8); else edi saved, the length and the text pushed, 0097b4b0 on
  // s's node (return 0097cbf7; ebx = the caller's with the low byte 0,
  // esi = s), then the pool's vf +8 (return 0097cc04).
  // the small-text pool's vf 8 (009c68d0), its return address at Y, when it
  // moved a node f to the overflow pool: 0047b040, 009c6410, 009c63a0 and
  // 0047a710 below it
  function tidyAt(m, Y, f) {
    const w = (k, v) => m.w32((Y - k) >>> 0, v >>> 0), args = [f.len + 1, f.text, f.len, f.node + 8, f.node + 6];
    const fs = oldFrame(m), o = pk32(m, 0x00d4bd14);
    w(8, f.len + 1); w(0xc, f.next); w(0x10, 0x009c68f2);
    w(0x14, f.cap); w(0x20, o); w(0x28, f.cap); w(0x2c, f.text); w(0x30, 0x0047b098);
    const Z = 0x3c, X = Z + 0x2c;                         // 009c6410, 009c63a0
    args.forEach((v, i) => { w(Z - 4 - 4 * i, v); w(Z + 0x28 - 4 * i, v); });
    w(Z, 0x0047b083);
    w(Z + 4, 0xffffffff); w(Z + 8, 0x00a8fb5b); if (fs !== null) w(Z + 0xc, fs); w(Z + 0x10, f.next); w(Z + 0x14, f.node);
    w(X, 0x009c64a7);
    w(X + 4, f.node + 8); w(X + 8, f.text); w(X + 0xc, f.next);
    w(X + 0x14, f.len); w(X + 0x18, f.text); w(X + 0x1c, f.to); w(X + 0x20, 0x009c63cc); w(X + 0x24, f.part);
    if (pk32(m, pk32(m, f.next) + 8) === 0x009c60e0) {    // then that pool's own
      w(4, 0xffffffff); w(8, 0x00a8fb5b); if (fs !== null) w(0xc, fs); w(0x10, f.next); w(0x18, 0x009c6101);
    }
  }
  function setTextAt(m, E, regs, s, text, st, r) {
    const w = (o, v) => m.w32((E - o) >>> 0, v >>> 0);
    const sv = (o, v) => { if (v !== undefined && v !== null) w(o, v); };
    sv(4, regs.ebx); sv(8, regs.esi);
    text >>>= 0;
    if (pk8(m, text) === 0x2d && pk8(m, text + 1) === 0 && (s >>> 0) !== 0x00eedc54) {
      w(0xc, 0x00eedc54); w(0x10, 0x0097cbd8);
      return;
    }
    let len = 0;
    while (pk8(m, (text + len) >>> 0)) len++;
    sv(0xc, regs.edi); w(0x10, len); w(0x14, text); w(0x18, 0x0097cbf7);
    const ebx = regs.ebx === undefined || regs.ebx === null ? null : (regs.ebx & ~0xff) >>> 0;
    // an empty text: 0097b4b0 saves esi, edi and returns (no node state; W1-X3)
    if (len === 0) { w(0x1c, s); sv(0x20, regs.edi); }
    else textCallAt(m, (E - 0x18) >>> 0, 0x0097b4b0, { ebx, ebp: regs.ebp, esi: s >>> 0, edi: regs.edi }, st, text, len, r);
    w(0x10, 0x0097cc04);                             // (0097b4b0 took its two arguments)
    if (SA.moved !== null) tidyAt(m, (E - 0x10) >>> 0, SA.moved);
  }
  // 0097cd70 (a STRING s constructed from a C string), entered at E: SEH
  // frame (state 1 at the end, handler 00a88373, the old fs:[0]); s and the
  // caller's esi saved; 0097abc0 on s + 4 (return 0097cd95: its own SEH
  // frame (state 0, 00a88348, fs:[0] = this frame), s + 4 and s saved,
  // 009c6b20 (return 0097abea) not written), which gives s the shared empty
  // node (00eedc64, one more reference); then 0097cbb0 with the text
  // (return 0097cdb6, esi = s).
  function constructAt(m, E, regs, s, text, empty, r) {
    const w = (o, v) => m.w32((E - o) >>> 0, v >>> 0);
    const sv = (o, v) => { if (v !== undefined && v !== null) w(o, v); };
    let fs = null;
    try { fs = pk32(m, TEB); } catch (e) { /* no thread block */ }
    s >>>= 0;
    w(4, 1); w(8, 0x00a88373); if (fs !== null) w(0xc, fs);
    w(0x10, s); sv(0x14, regs.esi);
    w(0x18, 0x0097cd95);
    const F = 0x18;
    w(F + 4, 0); w(F + 8, 0x00a88348); w(F + 0xc, (E - 0xc) >>> 0); w(F + 0x10, s + 4); w(F + 0x14, s);
    w(F + 0x18, 0x0097abea);
    w(0x18, text); w(0x1c, 0x0097cdb6);
    setTextAt(m, (E - 0x1c) >>> 0, Object.assign({}, regs, { esi: s }), s, text, empty, r);
  }

  // 0097abc0 (the node slot at `at` takes the shared empty node), entered at
  // E: SEH frame (state 0, handler 00a88348, the old fs:[0]), `at` and the
  // caller's esi saved, then 009c6b20 (return 0097abea) with the pools made:
  // its SEH frame (state -1, handler 00a8fc1d), ecx (= at), edi saved.
  function emptyAt(m, E, regs, at, fs) {
    const w = (o, v) => m.w32((E - o) >>> 0, v >>> 0);
    const sv = (o, v) => { if (v !== undefined && v !== null) w(o, v); };
    w(4, 0); w(8, 0x00a88348); if (fs !== null) w(0xc, fs);
    w(0x10, at); sv(0x14, regs.esi); w(0x18, 0x0097abea);
    w(0x1c, 0xffffffff); w(0x20, 0x00a8fc1d); w(0x24, E - 0xc); w(0x28, at); sv(0x2c, regs.edi);
  }
  // 0097ac50 (a STRING s copied from STRING src), entered at E: SEH frame
  // (state 1 at the end, handler 00a88373, the old fs:[0]), s and the
  // caller's esi saved; 0097abc0 on s + 4 (its return slot is written again
  // below); then src, the return address 0097ac8f and 0097ab00's three saves
  // (ebx, esi = s, edi).
  function copyAt(m, E, regs, s, src, fs) {
    const w = (o, v) => m.w32((E - o) >>> 0, v >>> 0);
    const sv = (o, v) => { if (v !== undefined && v !== null) w(o, v); };
    s >>>= 0;
    w(4, 1); w(8, 0x00a88373); if (fs !== null) w(0xc, fs);
    w(0x10, s); sv(0x14, regs.esi);
    emptyAt(m, (E - 0x18) >>> 0, Object.assign({}, regs, { esi: s }), s + 4, E - 0xc);
    w(0x18, src); w(0x1c, 0x0097ac8f);
    sv(0x20, regs.ebx); w(0x24, s); sv(0x28, regs.edi);
  }
  // 0097a030's frame at its entry esp E: ebx, ebp, edi (and, for the units,
  // esi) saved; the length written (00974440) at E-0x14, each unit
  // (00974410) at E-0x18, with ebx = the string, ebp = the stream, edi =
  // the length, esi = the unit's index. A unit's push has the upper half of
  // the node's address (0 past the text).
  function textWrite(R, f, ecx, args) {
    const m = R.m, E = R.sp, regs = R.regs, r = regs || {}, s = ecx >>> 0;
    const put = (o, v) => { if (v !== undefined && v !== null) m.w32((E - o) >>> 0, v); };
    const go = (o, ret, k, st, v, esi) => {
      put(o - 4, v); put(o, ret);
      R.sp = (E - o) >>> 0; R.regs = Object.assign({}, r, { ebx: s, ebp: st, edi: len, esi });
      try { return R.call(k, st, v); } finally { R.sp = E; R.regs = regs; }
    };
    let len = 0, i = 0;
    const io = {};
    io[0x00974440] = (mm, st, n) => {
      len = n;
      put(4, r.ebx); put(8, r.ebp); put(0xc, r.edi);
      const v = go(0x14, 0x0097a048, 0x00974440, st, n, r.esi);
      if (v & 0xff) put(0x10, r.esi);
      return v & 0xff;
    };
    io[0x00974410] = (mm, st, c) => {
      const n = pk32(m, (s + 4) >>> 0), hi = i > m.u16(n + 4) ? 0 : n & 0xffff0000;
      const v = go(0x18, 0x0097a07e, 0x00974410, st, (hi | c) >>> 0, i);
      i++;
      return v & 0xff;
    };
    return f(m, ecx, args, { io });
  }
  function oldFrame(m) { try { return pk32(m, TEB); } catch (e) { return null; } }

  function textPorts() {
    const out = {};
    for (const [a, f] of Object.entries(Text.PORTS)) {
      const addr = Number(a);
      out[addr] = (R, ecx, ...args) => {
        if (addr === 0x0097f010) return textRead(R, f, ecx, args);
        if (addr === 0x0097a030) return textWrite(R, f, ecx, args);
        const io = {};
        for (const k of IO) io[k] = (m, s, x) => R.call(k, s, x);
        if (addr === 0x0097b4b0 || addr === 0x0097b290) {
          const E = R.sp >>> 0, regs = R.regs || {}, st = nodeState(R.m, ecx);
          const r = f(R.m, ecx, args, { io });
          textCallAt(R.m, E, addr, regs, st, args[0], args[1], r);
          return r;
        }
        if (addr === 0x0097cd70) {
          const E = R.sp >>> 0, regs = R.regs || {};
          const empty = nodeState(R.m, pk32(R.m, 0x00eedc64));
          SA.moved = null;
          if (empty.cnt < 0xffff) empty.cnt = (empty.cnt + 1) & 0xffff;
          const r = f(R.m, ecx, args, { io });
          constructAt(R.m, E, regs, ecx, args[0], empty, pk32(R.m, (ecx + 4) >>> 0));
          return r;
        }
        if (addr === 0x0097ac50 || addr === 0x0097abc0) {
          const r = f(R.m, ecx, args, { io });
          const E = R.sp >>> 0, regs = R.regs || {}, fs = oldFrame(R.m);
          if (addr === 0x0097ac50) copyAt(R.m, E, regs, ecx, args[0], fs);
          else emptyAt(R.m, E, regs, ecx, fs);
          return r;
        }
        // an empty STRING: esi saved, then 0097abc0 on s + 4 (return 0097ac3b)
        if (addr === 0x0097ac30) {
          const r = f(R.m, ecx, args, { io });
          const E = R.sp >>> 0, regs = R.regs || {}, m = R.m;
          if (regs.esi !== undefined && regs.esi !== null) m.w32((E - 4) >>> 0, regs.esi);
          m.w32((E - 8) >>> 0, 0x0097ac3b);
          emptyAt(m, (E - 8) >>> 0, Object.assign({}, regs, { esi: ecx >>> 0 }), (ecx + 4) >>> 0, oldFrame(m));
          return r;
        }
        if (addr === 0x0097cbb0) {
          // the node's state only where the original reads it (W1-X3): not
          // for "-" (0097ab00) nor an empty text (0097b4b0 returns at once)
          const E = R.sp >>> 0, regs = R.regs || {}, t = args[0] >>> 0, c0 = pk8(R.m, t);
          const dash = c0 === 0x2d && pk8(R.m, (t + 1) >>> 0) === 0 && (ecx >>> 0) !== 0x00eedc54;
          const st = dash || c0 === 0 ? null : nodeState(R.m, pk32(R.m, (ecx + 4) >>> 0));
          SA.moved = null;
          const r = f(R.m, ecx, args, { io });
          setTextAt(R.m, E, regs, ecx, args[0], st, pk32(R.m, (ecx + 4) >>> 0));
          return r;
        }
        return f(R.m, ecx, args, { io });
      };
    }
    return out;
  }

  // leg E's ports by address
  const E_PORTS = Object.assign({}, Pool.PORTS, Table.PORTS, Small.PORTS, Clear.PORTS, Head.PORTS, Crt.PORTS,
    Main && Main.PORTS);
  // leg F's ports by address (W1-F)
  const F_PORTS = Object.assign({}, Club && Club.PORTS, Geo && Geo.PORTS,
    Load && Load.PORTS ? { 0x00a400ac: Load.PORTS[0x00a400ac] } : {});
  // leg H's ports by address (W1-H)
  const H_PORTS = Object.assign({}, Team && Team.PORTS, People && People.PORTS);
  // leg I's ports by address (W1-I)
  const I_PORTS = Object.assign({}, Lang && Lang.PORTS);
  // leg G's ports by address (W1-G)
  const G_PORTS = Object.assign({}, Names && Names.PORTS);

  // everything; `extra` (e.g. test stand-ins) last, so it can replace
  function register(R, extra) {
    R.register({ 0x009740c0: (R2, _, n) => R2.newMem(n) });
    R.register(Stream.PORTS);
    R.register(Files.PORTS);
    R.register(Util.PORTS);
    R.register(textPorts());
    R.register(E_PORTS);
    R.register(F_PORTS);
    R.register(H_PORTS);
    R.register(I_PORTS);
    R.register(G_PORTS);
    if (extra) R.register(extra);
    return R;
  }

  const api = { register, textPorts, tidyAt, E_PORTS, F_PORTS, H_PORTS, I_PORTS, G_PORTS };
  if (node && module.exports) module.exports = api;
  else root.CMGameDbLink = api;
})(this);
