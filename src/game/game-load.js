// W1-D2: the load-game's own helpers (GAME:load 0043bb30 and the
// SAVE_GAME_SUMMARY it reads), ported from cm0304.exe 4.1.5 and compared
// with it call by call (tools/game-oracle/w1d_load.py, w1d_trace.py;
// src/test/game-w1d.test.js).
//
// Also the bridge to W1-C's text ports (src/game/game-text.js), which use
// their own calling shape (m, ecx, [args], {io, frame}): textPorts(GT)
// gives them in the runtime's shape, with the stream calls they make (io)
// going to the runtime's ports, and a scratch frame below the caller's
// stack for the ones that keep locals there.
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';

  const u32 = v => v >>> 0;
  const i32 = v => v | 0;
  const Rt = node ? require('./game-rt.js') : root.CMGameRt;

  // a call entered at sp with its return address there and the registers
  // the caller holds; a saved register's slot (when its value is known)
  function callIn(R, sp, ret, regs, f) {
    const s = R.sp, old = R.regs;
    R.sp = u32(sp);
    if (ret !== null) R.m.w32(R.sp, ret);
    R.regs = Object.assign({}, old, regs);
    try { return f(); } finally { R.sp = s; R.regs = old; }
  }
  function saveReg(R, a, r) {
    const v = R.regs ? R.regs[r] : undefined;
    if (v !== undefined && v !== null) R.m.w32(u32(a), v);
  }

  function textPorts(GT) {
    const out = {};
    for (const [a, f] of Object.entries(GT.PORTS)) {
      out[a] = (R, ecx, ...args) => {
        const sp = R.sp;
        R.alloca(0x1000);
        const io = {
          [GT.READ_I32]: (m, s, p) => R.call(GT.READ_I32, s, p),
          [GT.READ_U16]: (m, s, p) => R.call(GT.READ_U16, s, p),
          [GT.WRITE_LEN]: (m, s, v) => R.call(GT.WRITE_LEN, s, v),
          [GT.WRITE_UNIT]: (m, s, v) => R.call(GT.WRITE_UNIT, s, v),
        };
        try {
          return f(R.m, u32(ecx), args.map(u32), { io, frame: u32(sp - 0x10) });
        } finally { R.sp = sp; }
      };
    }
    return out;
  }

  // 00435ec0: SAVE_GAME_SUMMARY read (the body of the save_game_summary.dat
  // step): two strings, sixteen pairs of strings (0x18 apart from +0x1c),
  // the date at +0x19c (its vf +0x10), two u32
  function readSummary(R, s, st) {
    R.vcall(u32(s + 4), 8, st);
    R.vcall(u32(s + 0x10), 8, st);
    for (let i = 0, p = u32(s + 0x28); i < 16; i++, p = u32(p + 0x18)) {
      R.vcall(u32(p - 0xc), 8, st);
      R.vcall(p, 8, st);
    }
    R.vcall(u32(s + 0x19c), 0x10, st);
    R.call(0x00974210, st, u32(s + 0x1a4));
    R.call(0x00974210, st, u32(s + 0x1a8));
    return 1;
  }

  // the network notices several GAME functions share: a static sender found
  // once (registry entry 1, kept at `slot`, its guard bit at slot + 4);
  // when the registry's entry 2 (network) has a client (count +0x2c, array
  // +0x24), the client's handler (+0x14) gets the call first (`handler`),
  // then the sender sends (`send`). The load has no network (count 0).
  function sender(R, slot) {
    const m = R.m;
    if ((m.u8(slot + 4) & 1) === 0) {
      m.w32(slot + 4, m.u32(slot + 4) | 1);
      m.w32(slot, R.call(0x009824d0, 0, 1));
    }
  }
  function toClients(R, net, handler, send) {
    const m = R.m;
    if (m.i32(net + 0x2c) <= 0) return;
    const c = R.vcall(u32(net + 0x24), 0x24, 0);
    if (c === 0) return;
    if (m.u32(c + 0x14) !== 0) handler(m.u32(c + 0x14));
    send();
  }

  // 00437d30: GAME: report a load step (kind byte, a text, two u32) as a
  // MESSAGE (an 11-byte-header memory stream) to the network clients
  function reportStep(R, g, kind, text, a, b) {
    const m = R.m;
    const sp = R.sp;
    const str = u32(sp - 0x3c), msg = u32(sp - 0x30);
    R.sp = u32(sp - 0x50);     // the frame as the stack held it: no 0xcd fill
    R.call(0x00981f20, msg);
    sender(R, 0x00d4a43c);
    R.call(0x0097ac50, str, text);
    const net = R.call(0x009824d0, 0, 2);
    R.call(0x00974400, msg, kind);
    R.call(0x0097a030, str, msg);
    R.call(0x00974440, msg, a);
    R.call(0x00974440, msg, b);
    R.call(0x00974400, msg, m.u8(g + 0xe0));
    toClients(R, net, h => R.call(0x00493d70, h, kind, str, a, b),
      () => R.call(0x0098bba0, m.u32(0x00d4a43c), msg, 0xfffffc20, 0));
    R.call(0x0097acb0, str);
    R.call(0x0097f180, msg);
    R.sp = sp;
  }
  // 00437ba0: GAME: tell the network clients the load has started (an
  // empty MESSAGE, code -0x3df)
  function reportStart(R) {
    const m = R.m;
    sender(R, 0x00d4a42c);
    const net = R.call(0x009824d0, 0, 2);
    const sp = R.sp;
    const msg = R.alloca(0x24);
    R.call(0x00981f20, msg);
    toClients(R, net, h => R.call(0x0048ebb0, h, 1),
      () => R.call(0x0098bba0, m.u32(0x00d4a42c), msg, 0xfffffc21, 0));
    R.call(0x0097f180, msg);
    R.sp = sp;
  }
  // 00437c90: GAME: tell them it has ended (no message, code -0x3de)
  function reportEnd(R) {
    const m = R.m;
    sender(R, 0x00d4a434);
    const net = R.call(0x009824d0, 0, 2);
    toClients(R, net, h => R.call(0x00491590, h), () => R.call(0x0098bcd0, m.u32(0x00d4a434), 0xfffffc22, 0));
  }

  // 0043ac70: delete the temporary files (type 00ab6258) in the save
  // folder (00eee4e0's 'colf' entry) or in the given FOLDER
  function deleteTemp(R, folder) {
    const m = R.m;
    const sp = R.sp;
    const f = R.alloca(0x10), lst = R.alloca(0x10), t = R.alloca(0x10);
    R.call(0x009800e0, f, 0x00eee4e0);
    m.w32(lst + 4, 0); m.w32(lst + 8, 0); m.w32(lst + 0xc, 0); m.w32(lst, 0x00adda04);
    if (folder !== 0) R.call(0x0097f770, f, folder);
    m.w32(t, 0x00ab60ac);
    R.call(0x00401090, t, 0x00ab6258);
    if ((R.call(0x00980200, f, t, lst, 0, 0) & 0xff) !== 0 && m.i32(lst + 8) > 0) {
      let i = 0;
      do {
        m.w32(t, 0x00ab60ac);
        R.call(0x00401090, t, 0x00ab6258);
        const d = R.vcall(lst, 0x24, i);
        R.call(0x00980720, f, u32(d + 0x10), t);
        i++;
        m.w32(t, 0x00ab534c);
      } while (i < m.i32(lst + 8));
    }
    R.call(0x0043ab80, lst);
    R.call(0x0097f700, f);
    R.sp = sp;
  }

  // -- the managers' resets before a load -----------------------------------
  // an embedded container's vf6 clear(destroy, free) with (1, 1)
  const clr = (R, a) => R.vcall(u32(a), 0x18, 1, 1);
  // a pointed-to container's (when there is one)
  const clrPtr = (R, p) => { if (p !== 0) R.vcall(p, 0x18, 1, 1); };
  // free an owned object after its destructor `dtor` (0 when kept)
  function dropOwned(R, slot, dtor, clear) {
    const m = R.m;
    const p = m.u32(slot);
    if (p !== 0) {
      R.call(dtor, p);
      R.free(p);
      if (clear) m.w32(slot, 0);
    }
  }
  // 00610620
  function resetA(R, o) {
    const m = R.m;
    dropOwned(R, u32(o + 0x18), 0x006b05a0, false);
    m.w32(o + 0x18, 0);
    for (const k of [8, 0x1c, 0x2c, 0x3c, 0x4c]) clr(R, o + k);
  }
  // 005d3f00
  function resetB(R, o) {
    for (const k of [8, 0x18, 0x2c]) clr(R, o + k);
    dropOwned(R, u32(o + 0x40), 0x006b05a0, true);
    dropOwned(R, u32(o + 0x44), 0x006b05a0, true);
  }
  // 007b0b80: RULE_GROUP_MANAGER vf2
  function resetRules(R, o) {
    const m = R.m;
    dropOwned(R, u32(o + 8), 0x007d5590, true);
    clr(R, o + 0xc);
    m.w8(o + 0x18, 0);
    m.w16(0x00d24744, 0xb);
    R.call(0x007b0af0, u32(o + 0x1c));
    m.w32(o + 0x2c, 0); m.w32(o + 0x30, 0);
  }
  // 006771b0: free the +4 buffer of each 0x14-byte entry at +0x50 (count
  // +0x54), then the array
  function freeEntries(R, o) {
    const m = R.m;
    if (m.u32(o + 0x50) === 0) return;
    for (let i = 0; i < m.i32(o + 0x54); i++) {
      const a = u32(m.u32(o + 0x50) + 0x14 * i + 4);
      const p = m.u32(a);
      if (p !== 0) { R.free(p); m.w32(u32(m.u32(o + 0x50) + 0x14 * i + 4), 0); }
    }
    R.free(m.u32(o + 0x50));
    m.w32(o + 0x50, 0);
  }
  // 00679a20
  function resetC(R, o) {
    const m = R.m;
    let p = m.u32(o + 0x4c);
    if (p !== 0) { R.free(p); m.w32(o + 0x4c, 0); }
    freeEntries(R, o);
    m.w8(o + 0x58, 0);
    p = m.u32(o + 0x5c);
    if (p !== 0) { R.free(p); m.w32(o + 0x5c, 0); }
  }

  // -- SAVE_GAME_SUMMARY ---------------------------------------------------------
  // +0 vftable, +4 and +0x10 STRING, +0x1c sixteen pairs of STRING (0x18
  // each), +0x19c SI_SHORT_DATE, +0x1a4 and +0x1a8 u32
  const VT_SUMMARY = 0x00add738, VT_STRING = 0x00ab53f8, VT_SHORT_DATE = 0x00ab53bc;
  // compiler helpers: `eh vector constructor iterator` (00a400ac) calls
  // ctor on each element in order; the destructor iterator (00a3ffce) calls
  // dtor from the last element back
  function vecCtor(R, p, size, n, ctor) { for (let i = 0; i < n; i++) R.call(ctor, u32(p + size * i)); }
  // the same as a call of its own: the frame it leaves (00a40578 makes it,
  // 00a405b3 ends it) is kept, for messages copy such dead bytes (008176b0).
  // Only for a caller that has put the arguments where the original does:
  // others call it at their own entry esp, where the frame would lie on
  // theirs
  function framedCtor(R, p, size, n, ctor) {
    const m = R.m, E = R.sp, was = R.regs, r = was || {}, w = (o, v) => m.w32(u32(E + o), v);
    if (!E || [p, size, n, ctor].some((v, i) => m.u32(u32(E + 4 + 4 * i)) !== u32(v))) return vecCtor(R, p, size, n, ctor);
    const keep = (o, v) => { if (v !== undefined && v !== null) w(o, v); };
    w(-8, 0x00c5b178); w(-0x10, 0x00a405c4);
    keep(-4, r.ebp); keep(-0x28, r.ebx); keep(-0x2c, r.esi); keep(-0x30, r.edi);
    w(-0x1c, E - 0x30); w(-0xc, 0x00c5b178); w(-0x24, 0); w(-8, 0);
    const TEB = 0x0efe0000, fs = m.segments && m.segments.some(g => g.base === TEB);   // (as seh of game-day-s08.js)
    if (fs) { w(-0x14, m.u32(TEB)); m.w32(TEB, u32(E - 0x14)); }
    try {
      for (let i = 0; ; i++) {
        w(-0x20, i);
        if (i >= (n | 0)) break;
        const at = u32(p + size * i);
        w(-0x34, 0x00a400d3);
        R.regs = Object.assign({}, r, { ebp: u32(E - 4), esi: at, ecx: at, eax: i });
        R.sp = u32(E - 0x34);
        R.call(ctor, at);
        w(4, u32(at + size));
      }
    } finally { R.sp = E; R.regs = was; if (fs) m.w32(TEB, m.u32(u32(E - 0x14))); }
    w(-0x24, 1); w(-8, 0xffffffff); w(-0x34, 0x00a400f3); w(-4, 0x00a400f3);
  }
  // the destructor iterator, with its frame when the caller has put the
  // arguments where the original does (as framedCtor)
  function vecDtor(R, p, size, n, dtor) {
    const m = R.m, E = R.sp, was = R.regs, r = was || {}, w = (o, v) => m.w32(u32(E + o), v);
    if (!E || [p, size, n, dtor].some((v, i) => m.u32(u32(E + 4 + 4 * i)) !== u32(v))) {
      for (let i = n - 1; i >= 0; i--) R.call(dtor, u32(p + size * i));
      return;
    }
    const keep = (o, v) => { if (v !== undefined && v !== null) w(o, v); };
    w(-0x10, 0x00a405c4);
    keep(-4, r.ebp); keep(-0x24, r.ebx); keep(-0x28, r.esi); keep(-0x2c, r.edi);
    w(-0x1c, E - 0x2c); w(-0xc, 0x00c5b168); w(-0x20, 0); w(-8, 0);
    const TEB = 0x0efe0000, fs = m.segments && m.segments.some(g => g.base === TEB);
    if (fs) { w(-0x14, m.u32(TEB)); m.w32(TEB, u32(E - 0x14)); }
    w(4, u32(p + Math.imul(size, n)));
    try {
      for (let i = (n | 0) - 1; ; i--) {
        w(0xc, i);
        if (i < 0) break;
        const at = u32(p + size * i);
        w(4, at); w(-0x30, 0x00a3fffc);
        R.regs = Object.assign({}, r, { ebp: u32(E - 4), esi: u32(size), ecx: at });
        R.sp = u32(E - 0x30);
        R.call(dtor, at);
      }
    } finally { R.sp = E; R.regs = was; if (fs) m.w32(TEB, m.u32(u32(E - 0x14))); }
    w(-0x20, 1); w(-8, 0xffffffff); w(-0x30, 0x00a40013); w(-4, 0x00a40013);
  }
  // 00435110: clear (every string emptied, date 1900-0, the two words 0)
  function summaryClear(R, s) {
    const m = R.m;
    R.call(0x0097efa0, u32(s + 4));
    R.call(0x0097efa0, u32(s + 0x10));
    for (let i = 0, p = u32(s + 0x28); i < 16; i++, p = u32(p + 0x18)) {
      R.call(0x0097efa0, u32(p - 0xc));
      R.call(0x0097efa0, p);
    }
    m.w16(s + 0x1a2, 0x76c); m.w16(s + 0x1a0, 0); m.w32(s + 0x1a4, 0); m.w32(s + 0x1a8, 0);
  }
  // 00435170 / 004351d0: a pair of strings, constructor and destructor
  function pairNew(R, p) {
    R.call(0x0097ac30, p); R.m.w32(p, VT_STRING);
    R.call(0x0097ac30, u32(p + 0xc)); R.m.w32(p + 0xc, VT_STRING);
    return p;
  }
  function pairFree(R, p) { R.call(0x00401290, u32(p + 0xc)); R.call(0x00401290, p); }
  // 00436990: constructor
  function summaryNew(R, s) {
    const m = R.m;
    m.w32(s, VT_SUMMARY);
    R.call(0x0097ac30, u32(s + 4)); m.w32(s + 4, VT_STRING);
    R.call(0x0097ac30, u32(s + 0x10)); m.w32(s + 0x10, VT_STRING);
    vecCtor(R, u32(s + 0x1c), 0x18, 0x10, 0x00435170);
    m.w32(s + 0x19c, VT_SHORT_DATE); m.w16(s + 0x1a2, 0x76c); m.w16(s + 0x1a0, 0);
    summaryClear(R, s);
    return s;
  }
  // 00436a40: destructor
  function summaryFree(R, s) {
    const m = R.m;
    m.w32(s, VT_SUMMARY);
    m.w32(s + 0x19c, VT_SHORT_DATE);
    vecDtor(R, u32(s + 0x1c), 0x18, 0x10, 0x004351d0);
    R.call(0x00401290, u32(s + 0x10));
    R.call(0x00401290, u32(s + 4));
  }

  // 004364a0: GAME: every manager's reset before a load. The managers come
  // from the registry by their ids (bytes at 00d0d30a..00d0d32d); a few
  // looked up are not used. Then 00740ef0 on 00d54ec8 and +0x58 = 1.
  const RESET_KEYS = [0x30e, 0x30c, 0x30d, -1, 0x312, 0x310, 0x314, 0x315, 0x319, 0x316, 0x318, 0x317, 0x31e,
    0x31a, 0x30a, 0x313, 0x31c, 0x31d, 0x31f, 0x325, 0x320, 0x323, 0x324, 0x326, 0x32d, 0x327, 0x328, 0x329, 0x32b];
  const RESETS = [[0x30c, 0x007b0b80], [0x30d, 0x006506f0], [0x30e, 0x00649c10], [0x312, 0x006cbac0],
    [0x310, 0x00679a20], [0x315, 0x00621ae0], [0x319, 0x009c58d0], [0x318, 0x006b3870], [0x317, 0x006a60b0],
    [0x31a, 0x0065e820], [0x30a, 0x009c58d0], [0x31e, 0x0066dce0], [0x31d, 0x00610620], [0x31f, 0x006b6130],
    [0x325, 0x005d3f00], [0x323, 0x006506f0], [0x326, 0x00657780], [0x328, 0x005df650], [0x329, 0x006a3f60],
    [0x32d, 0x009c58d0], [-2, 0x00740ef0], [0x327, 0x00651930]];
  function resetAll(R, g) {
    const m = R.m;
    const got = new Map();
    for (const k of RESET_KEYS) got.set(k, R.call(0x009824d0, 0, k < 0 ? 1 : m.u8(0x00d0d000 + k)));
    for (const [k, f] of RESETS) R.call(f, k === -2 ? 0x00d54ec8 : got.get(k));
    m.w8(g + 0x58, 1);
  }
  // 00436750: a date (+0xac) a period after the global date at 00d54f98:
  // by the byte at +0x167 (0: none, 1: 7 days, 2: 30, 3: 92, 4: 365)
  function periodEnd(R, o) {
    const m = R.m;
    const k = m.u8(o + 0x167);
    if (k > 4) return;
    if (k === 0) { m.w16(o + 0xae, 0x76c); m.w16(o + 0xac, 0); return; }
    const sp = R.sp;
    const out = R.alloca(0xc);
    const p = R.call(0x00995c20, 0x00d54f98, out, [0, 7, 0x1e, 0x5c, 0x16d][k]);
    m.w16(o + 0xae, m.u16(p + 6));
    m.w16(o + 0xac, m.u16(p + 4));
    R.sp = sp;
  }

  // the records of a database table (the table object at *tbl): entry k is
  // the first part's vf9 (+0xc, below its count at +0x14) or the whole
  // table's vf9 (below the count at [*tbl]+8)
  function eachRecord(R, tbl, fn) {
    const m = R.m;
    let d = m.u32(tbl);
    if (d === 0) return;
    let n = m.i32(m.u32(d) + 8);
    for (let k = 0; k < n; k++) {
      let e;
      if (k < m.i32(d + 0x14)) e = R.vcall(u32(d + 0xc), 0x24, k);
      else if (k < n) e = R.vcall(m.u32(d), 0x24, k);
      else e = 0;
      if (e !== 0) fn(e);
      d = m.u32(tbl);
      n = m.i32(m.u32(d) + 8);
    }
  }
  // 006b3870: drop every club's and nation's (tables 00d54ef4, 00d54edc)
  // owned objects at +0x50, +0x4c (00579740) and +0x54 (006a9830), then
  // this manager's four at +0x18, +0x20, +0x24, +0x1c (006b05a0)
  function resetTeams(R, o) {
    const m = R.m;
    const drop = e => {
      dropOwned(R, u32(e + 0x50), 0x00579740, true);
      dropOwned(R, u32(e + 0x4c), 0x00579740, true);
      dropOwned(R, u32(e + 0x54), 0x006a9830, true);
    };
    eachRecord(R, 0x00d54ef4, drop);
    eachRecord(R, 0x00d54edc, drop);
    for (const k of [0x18, 0x20, 0x24, 0x1c]) { dropOwned(R, u32(o + k), 0x006b05a0, false); m.w32(o + k, 0); }
  }

  // 00657780: drop every person's (table 00d54efc) object behind
  // 00722010 -> 00654f30 (destructor 004c4890) and clear its +0x2c; then
  // this manager's +8 (006b05a0)
  function resetPeople(R, o) {
    eachRecord(R, 0x00d54efc, e => {
      if (R.call(0x00722010, e) === 0) return;
      if (R.call(0x00654f30, R.call(0x00722010, e)) === 0) return;
      const y = R.call(0x00654f30, R.call(0x00722010, e));
      if (y !== 0) { R.call(0x004c4890, y); R.free(y); }
      R.m.w32(u32(R.call(0x00722010, e) + 0x2c), 0);
    });
    dropOwned(R, u32(o + 8), 0x006b05a0, true);
  }

  // -- registry -----------------------------------------------------------------
  // 00994b90 (cdecl): the registry key path for value `a` into STRING
  // `out`: "Software\\<company>\\<product>\\ Version <n>\\<a>" from the product
  // record at [00eef0f0] (+0xc name, +0x18 version); 0 when there is none
  function regKey(R, a, out) {
    const m = R.m;
    const info = R.call(0x009869f0, 0);
    if (info === 0) return 0;
    const E = R.sp;
    R.alloca(0x20);
    R.call(0x0097cef0, out, 0x00c48554);
    R.call(0x0097bb30, out, 0x5c);
    R.call(0x0097bb70, out, u32(info + 0xc) === 0 ? 0 : u32(info + 0x10));
    R.call(0x0097bdb0, out, 0x00c48548);
    const tmp = u32(E - 0x18);
    const v = R.call(0x0097ef40, tmp, m.u32(info + 0x18));
    R.call(0x0097bb70, out, v === 0 ? 0 : u32(v + 4));
    R.call(0x0097acb0, tmp);
    R.call(0x0097bb30, out, 0x5c);
    R.call(0x0097bb70, out, a === 0 ? 0 : u32(a + 4));
    R.sp = E;
    return 1;
  }
  // 00994f90 (cdecl): write wide string `val` as value `name` under the
  // key for `a` (HKEY_CURRENT_USER); 1 when written. Proceeds when `a` is
  // not empty or `name` is empty (as the original tests them). The write
  // itself (RegCreateKeyExA / RegSetValueExA / RegCloseKey) has no stand-in
  // in the oracle either: reaching it throws Unported.
  function regWrite(R, a, name, val) {
    const E = R.sp;
    R.alloca(0x2054);
    const key = u32(E - 0x204c);
    R.call(0x0097ac30, key);
    let ok = R.call(0x0097a690, a) & 0xff;
    if (ok !== 0) ok = (R.call(0x0097a690, name) & 0xff) === 0 ? 0 : 1; else ok = 1;
    if (ok !== 0) ok = R.call(0x00994b90, 0, a, key) & 0xff;
    if (ok === 0) {
      R.call(0x0097acb0, key);
      R.sp = E;
      return 0;
    }
    R.sp = E;
    throw new Rt.Unported('00994f90: registry write (RegCreateKeyExA) has no stand-in');
  }

  // 007d7150: the fixture day list for date d, part k: follow the year
  // chain (+0x5c0, year at +0x5ba; 007d6e50 fills the next year when it is
  // another), then [[this + 4*day] + 4*k] (day at d+4, signed)
  function dayList(R, t, d, k) {
    const m = R.m;
    saveReg(R, u32(R.sp - 4), 'esi'); saveReg(R, u32(R.sp - 8), 'edi');
    let y = m.u16(d + 6);
    while (y !== m.u16(t + 0x5ba)) {
      const n = m.u32(t + 0x5c0);
      if (n === 0) return 0;
      if (m.u16(n + 0x5ba) !== y) R.call(0x007d6e50, n, y);
      t = m.u32(t + 0x5c0);
      y = m.u16(d + 6);
    }
    return m.u32(u32(m.u32(u32(t + 4 * m.i16(d + 4))) + 4 * ((k << 24) >> 24)));
  }

  // -- fixtures of a date range (the match day step 0061c970) -----------------
  const s8 = v => (v << 24) >> 24;
  const s16 = v => (v << 16) >> 16;
  // date a before date b ((year u16 +6, day i16 +4, part i8 +8) in order)
  function dateBefore(m, a, b) {
    const ya = m.u16(a + 6), yb = m.u16(b + 6);
    if (ya !== yb) return ya < yb;
    const da = m.i16(a + 4), db = m.i16(b + 4);
    if (da !== db) return da < db;
    return s8(m.u8(a + 8)) < s8(m.u8(b + 8));
  }
  // 007d6480 (stdcall, this kept): the ids (+0x2c, one byte, -1 none) of
  // the competitions of the registry entry at [00d0d30c], each once, into
  // buf; returns their count (or the entry's own count byte when that is
  // not positive). The loop index is a byte in a dword local whose upper
  // bytes are never set: the whole dword goes to the array's vf9 (the
  // original reads them as the stack left them). Only the unfiltered calls
  // are ported (club, match and competition all 0, or the competition's
  // vf +0x100 giving the entry); the others throw.
  function compIds(R, _t, buf, club, match, comp) {
    const m = R.m;
    const E = R.sp;
    R.sp = u32(E - 0x2c);
    let count = 0;
    const reg = R.call(0x009824d0, 0, m.u8(0x00d0d30c));
    if (match !== 0) {
      R.call(0x0074d2f0, m.u32(match + 0x10));
      throw new Rt.Unported('007d6480: a match filter');
    }
    const kSlot = u32(E - 8);
    const n0 = m.u8(reg + 0x14);
    m.w8(kSlot, 0);
    if (s8(n0) <= 0) { R.sp = E; return n0; }
    do {
      const e = R.vcall(u32(reg + 0xc), 0x24, m.u32(kSlot));
      if (m.u8(e + 0x2c) !== 0xff) {
        let add;
        if (club === 0 && match === 0 && comp === 0) add = true;
        else if (comp !== 0 && u32(R.vcall(comp, 0x100)) === u32(e)) add = true;
        else throw new Rt.Unported('007d6480: a filtered competition (007d6572)');
        if (add) {
          const c = m.u8(e + 0x2c);
          let i = 0, seen = false;
          for (; s8(i) < s8(count); i = (i + 1) & 0xff) if (m.u8(u32(buf + s8(i))) === c) { seen = true; break; }
          if (!seen) { m.w8(u32(buf + s8(count)), c); count = (count + 1) & 0xff; }
        }
      }
      m.w8(kSlot, (m.u8(kSlot) + 1) & 0xff);
    } while (s8(m.u8(kSlot)) < s8(m.u8(reg + 0x14)));
    R.sp = E;
    return count;
  }
  // 007d9b40 (thiscall, 8 arguments): the fixtures from date `from` to
  // date `to` (by day; checked against the range when `inRange`), of
  // competition `comp` (0 any), club `club` (0 any; either side), not
  // played when `unplayed` (the fixture's vf0), with the bytes +0x48 and
  // +0x49 when not -1; a new list (0x10 bytes, vftable 00c26518, fixtures
  // added by its vf1) or 0
  function fixtures(R, t, from, to, inRange, comp, club, unplayed, b48, b49) {
    const m = R.m;
    const E = R.sp;
    R.sp = u32(E - 0xb0);      // no 0xcd fill: a later news record (+0x1d) copies what the stack held
    const cur = u32(E - 0x90), buf = u32(E - 0x70), out = u32(E - 0x7c);
    let list = 0;
    // the frame's own words (a new round's +0x18 and +0x3c copy the saved
    // esi and what 009824d0 left): the exception record, this, the four
    // registers as far as they are known
    const g = R.regs || {}, fr = (o, v) => m.w32(u32(E - o), v), TEB = 0x0efe0000;
    fr(4, 0xffffffff); fr(8, 0x00a7b6eb);
    const teb = m.segments.some(q => q.base === TEB);
    if (teb) { fr(0xc, m.u32(TEB)); m.w32(TEB, u32(E - 0xc)); }
    [['ebx', 0xa4], ['ebp', 0xa8], ['esi', 0xac], ['edi', 0xb0]].forEach(([k, o]) => { if (g[k] !== undefined && g[k] !== null) fr(o, g[k]); });
    fr(0x80, t); fr(0x9c, 0);
    // esi, edi as the original holds them (ebp is from, ebx 0), for the frames below
    const known = R.regs !== undefined && R.regs !== null && R.regs.esi !== undefined && R.regs.esi !== null;
    let esi = known ? u32(R.regs.esi) : 0, whole = known, edi = u32(to);
    m.w16(cur + 6, 0x76c); m.w16(cur + 4, 0); m.w32(cur, 0x00add61c); m.w8(cur + 8, 0);
    fr(4, 0);
    [0x007d9ba3, buf, club, 0, comp].forEach((v, i) => fr(0xc4 - 4 * i, v));
    const n = callIn(R, E - 0xc4, null, { ebx: 0 }, () => R.call(0x007d6480, t, buf, club, 0, comp)) & 0xff;
    R.sp = u32(E - 0xb0);
    // a call of the loop: ebx 0, ebp the first date
    const go = (o, ret, f) => callIn(R, E - o, ret, { ebx: 0, ebp: u32(from), esi: whole ? esi : undefined, edi }, f);
    m.w8(u32(E - 0x9d), n);
    m.w16(cur + 6, m.u16(from + 6)); m.w16(cur + 4, m.u16(from + 4)); m.w8(cur + 8, m.u8(from + 8));
    while (!dateBefore(m, to, cur)) {
      esi = u32((esi & 0xffff0000) | m.u16(to + 6)); edi = u32(to);
      if (s8(n) > 0) {
        for (let j = 0; j < n; j++) {
          fr(0x94, u32(buf + j)); fr(0x84, n - j);
          const id = m.u8(u32(buf + j));
          fr(0xb4, id); fr(0xb8, cur);
          const day = go(0xbc, 0x007d9c2c, () => R.call(0x007d7150, t, cur, id));
          edi = u32(day);
          if (day === 0 || m.i16(day + 8) <= 0) continue;
          fr(0x98, 0);
          for (let i = 0; s16(i) < m.i16(day + 8); i = u32(i + 1), fr(0x98, i)) {
            fr(0xb4, i);
            const e = go(0xb8, 0x007d9c50, () => R.vcall(day, 0x24, i));
            esi = u32(e); whole = true;
            if ((inRange & 0xff) !== 0 && (dateBefore(m, e + 0x24, from) || dateBefore(m, to, e + 0x24))) continue;
            if (comp !== 0 && m.u32(e + 4) !== u32(comp)) continue;
            if ((b48 & 0xff) !== 0xff && m.u8(e + 0x48) !== (b48 & 0xff)) continue;
            if ((b49 & 0xff) !== 0xff && m.u8(e + 0x49) !== (b49 & 0xff)) continue;
            if (club !== 0 && m.u32(e + 0x10) !== u32(club) && m.u32(e + 0x18) !== u32(club)) continue;
            if ((unplayed & 0xff) !== 0 && (go(0xb4, 0x007d9d2a, () => R.vcall(e, 0)) & 0xff) !== 0) continue;
            if (list === 0) {
              fr(0xb4, 0x10); fr(0xb8, 0x007d9d3b);
              const p = R.newMem(0x10);
              if (p !== 0) { m.w32(p + 4, 0); m.w16(p + 8, 0); m.w16(p + 0xc, 0); m.w32(p, 0x00c26518); }
              list = p; fr(0x9c, p);
            }
            const x = go(0xb4, 0x007d9d62, () => R.vcall(e, 0xc));
            fr(0xb4, x);
            go(0xb8, 0x007d9d6c, () => R.vcall(list, 4, x));
          }
        }
      }
      if (s8(n) > 0) { fr(0x94, u32(buf + n)); fr(0x84, 0); }
      fr(0xb4, 1); fr(0xb8, out);
      if (!whole) m.w16(u32(E - 0xe4), esi & 0xffff);           // (si only: the slot 00995c20 saves esi in)
      const p = go(0xbc, 0x007d9da7, () => R.call(0x00995c20, cur, out, 1));
      m.w16(cur + 6, m.u16(p + 6)); m.w16(cur + 4, m.u16(p + 4)); m.w8(cur + 8, m.u8(p + 8));
      m.w32(out, 0x00ab53bc);
    }
    if (teb) m.w32(TEB, m.u32(u32(E - 0xc)));
    R.sp = E;
    return list;
  }
  // 0061c430 (the fixtures of a date range, handled): game-matchday-b6.js
  // (W1-Z10), registered below.
  const PORTS = {
    0x007d6480: (R, t, buf, club, match, comp) => compIds(R, t, buf, club, match, comp),
    0x007d9b40: (R, t, from, to, inRange, comp, club, unplayed, b48, b49) => fixtures(R, t, from, to, inRange, comp, club, unplayed, b48, b49),
    0x007d7150: (R, t, d, k) => dayList(R, t, d, k),
    0x00994b90: (R, _, a, out) => regKey(R, a, out),
    0x00994f90: (R, _, a, name, val) => regWrite(R, a, name, val),
    // 00994c90: GetTickCount thunk
    0x00994c90: (R) => R.env.getTickCount(),
    // CRT thunks
    0x009740b0: (R, _, p) => { R.free(p); },
    0x00a3ff52: (R, _, p) => { R.free(p); },
    0x00a3ff4c: (R, _, p, n) => R.realloc(p, n),
    0x00a3ff58: (R, _, c) => R.tolower(c),
    // 00a400ac / 00a3ffce: the compiler's vector constructor / destructor
    // iterators (stdcall; the dtor argument of the first is only for the
    // unwind)
    0x00a400ac: (R, _, p, size, n, ctor) => framedCtor(R, p, size, n, ctor),
    0x00a3ffce: (R, _, p, size, n, dtor) => { vecDtor(R, p, size, n, dtor); },
    0x00657780: (R, o) => resetPeople(R, o),
    0x006b3870: (R, o) => resetTeams(R, o),
    0x004364a0: (R, g) => resetAll(R, g),
    0x00436750: (R, o) => periodEnd(R, o),
    0x00435110: (R, s) => summaryClear(R, s),
    0x00435170: (R, p) => pairNew(R, p),
    0x004351d0: (R, p) => pairFree(R, p),
    0x00436990: (R, s) => summaryNew(R, s),
    0x00436a40: (R, s) => summaryFree(R, s),
    // manager resets
    0x005abab0: (R, o) => {                         // (esi saved; two 1s pushed)
      const E = R.sp;
      saveReg(R, E - 4, 'esi');
      for (const [k, ret] of [[8, 0x005ababf], [0xc, 0x005abacb]]) {
        const p = R.m.u32(o + k);
        R.m.w32(u32(E - 8), 1); R.m.w32(u32(E - 0xc), 1);
        callIn(R, E - 0x10, ret, { esi: u32(o) }, () => clrPtr(R, p));
      }
    },
    0x00429b40: (R, o) => R.call(0x005abab0, o),      // (a jump)
    0x005df650: (R, o) => { const p = R.m.u32(o + 8); if (p !== 0) { R.vcall(p, 0, 1); R.m.w32(o + 8, 0); } },
    0x00621ae0: (R, o) => { clr(R, o + 0x18); },
    0x00649c10: (R, o) => { clr(R, o + 0x10); },
    0x006506f0: (R, o) => { clr(R, o + 8); },
    0x006a60b0: (R, o) => { clr(R, o + 8); clr(R, o + 0x18); },
    0x006dc560: () => 0x00d53eb0,
    0x006b6130: (R, o) => {
      R.m.w32(o + 8, 0); clr(R, o + 0xc); clr(R, o + 0x1c);
      R.m.w32(o + 0x48, 0); R.m.w32(o + 0x4c, 0); R.m.w32(o + 0x44, 0);
    },
    0x006a3f60: (R, o) => { clrPtr(R, R.m.u32(o + 0x1c)); clrPtr(R, R.m.u32(o + 0x20)); },
    0x00679a20: (R, o) => resetC(R, o),
    0x006771b0: (R, o) => freeEntries(R, o),
    0x00610620: (R, o) => resetA(R, o),
    0x005d3f00: (R, o) => resetB(R, o),
    0x0065e820: (R, o) => { R.m.w16(o + 0x8c, 0xffff); for (const k of [0xc, 0x1c, 0x2c, 0x5c, 0x6c]) clr(R, o + k); },
    0x0066dce0: (R, o) => { R.m.w16(o + 8, 5); for (const k of [0xc, 0x1c, 0x2c, 0x3c, 0x4c]) clr(R, o + k); },
    0x007b0b80: (R, o) => resetRules(R, o),
    // 006cbac0: six containers, sixty lists (0x10 apart from +0x70), four
    // containers, one list, one container
    0x006cbac0: (R, o) => {
      for (const k of [8, 0x18, 0x28, 0x38, 0x454, 0x43c]) clr(R, o + k);
      for (let i = 0; i < 0x3c; i++) R.call(0x007e9370, u32(o + 0x70 + 0x10 * i));
      for (const k of [0x4c, 0x464, 0x470, 0x490]) clr(R, o + k);
      R.call(0x007e9370, u32(o + 0x5c));
      clr(R, o + 0x480);
    },
    0x00651930: (R, o) => {
      R.m.w32(o + 8, 0); R.m.w32(o + 0xc, 0);
      clr(R, o + 0x10); clr(R, o + 0x20);
      R.m.w8(o + 0x30, 0);
      for (const k of [0x34, 0x44, 0x54, 0x64, 0x74, 0x84]) clr(R, o + k);
    },
    // 00428120: the registry entry for the key at 00d0d30c, its +8
    0x00428120: (R) => {
      const k = R.m.u8(0x00d0d30c), E = R.sp;
      R.m.w32(u32(E - 4), k);
      return R.m.u32(u32(callIn(R, E - 8, 0x0042812d, {}, () => R.call(0x009824d0, 0, k)) + 8));
    },
    // 00435340: copy a date into +0xbc
    0x00435340: (R, o, d) => { R.m.w16(o + 0xbe, R.m.u16(d + 6)); R.m.w16(o + 0xbc, R.m.u16(d + 4)); },
    // 00436be0: the network's client i (00436be0 tail-calls the array's vf9)
    0x00436be0: (R, o, i) => (i32(i) < R.m.i32(o + 0x2c) ? R.vcall(u32(o + 0x24), 0x24, i) : 0),
    0x00435ec0: (R, s, st) => readSummary(R, s, st),
    0x00437d30: (R, g, kind, text, a, b) => reportStep(R, g, kind, text, a, b),
    0x00437ba0: (R) => reportStart(R),
    0x00437c90: (R) => reportEnd(R),
    0x0043ac70: (R, _, folder) => deleteTemp(R, folder),
    0x007b2580: (R, o) => fixtureCopy(R, o),
  };
  // W1-Z5: the handling of today's fixtures under 0061c430 (game-matchday.js)
  Object.assign(PORTS, (node ? require('./game-matchday.js') : root.CMGameMatchday).PORTS);
  Object.assign(PORTS, (node ? require('./game-matchday-b4a.js') : root.CMGameMatchdayB4a).PORTS);
  Object.assign(PORTS, (node ? require('./game-matchday-b7.js') : root.CMGameMatchdayB7).PORTS);
  Object.assign(PORTS, (node ? require('./game-matchday-b3.js') : root.CMGameMatchdayB3).PORTS);
  Object.assign(PORTS, (node ? require('./game-matchday-b4b.js') : root.CMGameMatchdayB4b).PORTS);
  Object.assign(PORTS, (node ? require('./game-matchday-b5.js') : root.CMGameMatchdayB5).PORTS);
  Object.assign(PORTS, (node ? require('./game-matchday-b6.js') : root.CMGameMatchdayB6).PORTS);
  Object.assign(PORTS, (node ? require('./game-day-lp.js') : root.CMGameDayLp).PORTS);
  Object.assign(PORTS, (node ? require('./game-day-db.js') : root.CMGameDayDb).PORTS);
  Object.assign(PORTS, (node ? require('./game-day-md1.js') : root.CMGameDayMd1).PORTS);
  Object.assign(PORTS, (node ? require('./game-day-md2.js') : root.CMGameDayMd2).PORTS);
  Object.assign(PORTS, (node ? require('./game-day-h1.js') : root.CMGameDayH1).PORTS);
  Object.assign(PORTS, (node ? require('./game-day-fx.js') : root.CMGameDayFx).PORTS);
  Object.assign(PORTS, (node ? require('./game-day-ma.js') : root.CMGameDayMa).PORTS);
  Object.assign(PORTS, (node ? require('./game-day-cr.js') : root.CMGameDayCr).PORTS);
  Object.assign(PORTS, (node ? require('./game-day-md3.js') : root.CMGameDayMd3).PORTS);
  Object.assign(PORTS, (node ? require('./game-day-mb.js') : root.CMGameDayMb).PORTS);
  Object.assign(PORTS, (node ? require('./game-day-wg.js') : root.CMGameDayWg).PORTS);
  Object.assign(PORTS, (node ? require('./game-day-wg2.js') : root.CMGameDayWg2).PORTS);
  Object.assign(PORTS, (node ? require('./game-day-hnp.js') : root.CMGameDayHnp).PORTS);
  Object.assign(PORTS, (node ? require('./game-day-ai1.js') : root.CMGameDayAi1).PORTS);
  Object.assign(PORTS, (node ? require('./game-day-news.js') : root.CMGameDayNews).PORTS);
  Object.assign(PORTS, (node ? require('./game-day-szn.js') : root.CMGameDaySzn).PORTS);
  Object.assign(PORTS, (node ? require('./game-day-item.js') : root.CMGameDayItem).PORTS);
  Object.assign(PORTS, (node ? require('./game-day-szn2.js') : root.CMGameDaySzn2).PORTS);
  Object.assign(PORTS, (node ? require('./game-day-con.js') : root.CMGameDayCon).PORTS);
  Object.assign(PORTS, (node ? require('./game-day-cdue.js') : root.CMGameDayCdue).PORTS);
  Object.assign(PORTS, (node ? require('./game-day-tof.js') : root.CMGameDayTof).PORTS);
  Object.assign(PORTS, (node ? require('./game-day-shl.js') : root.CMGameDayShl).PORTS);
  Object.assign(PORTS, (node ? require('./game-day-slr.js') : root.CMGameDaySlr).PORTS);
  Object.assign(PORTS, (node ? require('./game-day-sld.js') : root.CMGameDaySld).PORTS);
  Object.assign(PORTS, (node ? require('./game-day-slv.js') : root.CMGameDaySlv).PORTS);
  Object.assign(PORTS, (node ? require('./game-day-src.js') : root.CMGameDaySrc).PORTS);
  Object.assign(PORTS, (node ? require('./game-day-sco.js') : root.CMGameDaySco).PORTS);
  Object.assign(PORTS, (node ? require('./game-day-cde.js') : root.CMGameDayCde).PORTS);
  Object.assign(PORTS, (node ? require('./game-day-ctr.js') : root.CMGameDayCtr).PORTS);  // W2-CTR
  Object.assign(PORTS, (node ? require('./game-day-val.js') : root.CMGameDayVal).PORTS);
  Object.assign(PORTS, (node ? require('./game-day-shn.js') : root.CMGameDayShn).PORTS);
  Object.assign(PORTS, (node ? require('./game-day-wag.js') : root.CMGameDayWag).PORTS);
  Object.assign(PORTS, (node ? require('./game-day-prw.js') : root.CMGameDayPrw).PORTS);
  Object.assign(PORTS, (node ? require('./game-day-med.js') : root.CMGameDayMed).PORTS);
  Object.assign(PORTS, (node ? require('./game-day-mor.js') : root.CMGameDayMor).PORTS);  // W2-MOR
  Object.assign(PORTS, (node ? require('./game-day-cwg.js') : root.CMGameDayCwg).PORTS);
  Object.assign(PORTS, (node ? require('./game-day-ask.js') : root.CMGameDayAsk).PORTS);  // W2-ASK
  Object.assign(PORTS, (node ? require('./game-day-trn.js') : root.CMGameDayTrn).PORTS);
  Object.assign(PORTS, (node ? require('./game-day-slt.js') : root.CMGameDaySlt).PORTS);
  Object.assign(PORTS, (node ? require('./game-day-cdy.js') : root.CMGameDayCdy).PORTS);
  Object.assign(PORTS, (node ? require('./game-day-mov.js') : root.CMGameDayMov).PORTS);
  Object.assign(PORTS, (node ? require('./game-day-sm1.js') : root.CMGameDaySm1).PORTS);
  Object.assign(PORTS, (node ? require('./game-day-sm2.js') : root.CMGameDaySm2).PORTS);
  Object.assign(PORTS, (node ? require('./game-day-qkm.js') : root.CMGameDayQkm).PORTS);
  Object.assign(PORTS, (node ? require('./game-day-clb.js') : root.CMGameDayClb).PORTS);
  Object.assign(PORTS, (node ? require('./game-day-fin.js') : root.CMGameDayFin).PORTS);
  Object.assign(PORTS, (node ? require('./game-day-tr2.js') : root.CMGameDayTr2).PORTS);
  Object.assign(PORTS, (node ? require('./game-day-mdx.js') : root.CMGameDayMdx).PORTS);
  Object.assign(PORTS, (node ? require('./game-day-d22.js') : root.CMGameDayD22).PORTS);
  Object.assign(PORTS, (node ? require('./game-day-tre.js') : root.CMGameDayTre).PORTS);
  Object.assign(PORTS, (node ? require('./game-day-s07.js') : root.CMGameDayS07).PORTS);
  Object.assign(PORTS, (node ? require('./game-day-m22.js') : root.CMGameDayM22).PORTS);
  Object.assign(PORTS, (node ? require('./game-day-s08.js') : root.CMGameDayS08).PORTS);
  Object.assign(PORTS, (node ? require('./game-day-s10.js') : root.CMGameDayS10).PORTS);
  Object.assign(PORTS, (node ? require('./game-day-s09.js') : root.CMGameDayS09).PORTS);
  Object.assign(PORTS, (node ? require('./game-day-s11.js') : root.CMGameDayS11).PORTS);
  Object.assign(PORTS, (node ? require('./game-day-r4.js') : root.CMGameDayR4).PORTS);
  Object.assign(PORTS, (node ? require('./game-new-br.js') : root.CMGameNewBr).PORTS);
  Object.assign(PORTS, (node ? require('./game-new-n9.js') : root.CMGameNewN9).PORTS);
  Object.assign(PORTS, (node ? require('./game-new-n3.js') : root.CMGameNewN3).PORTS);
  Object.assign(PORTS, (node ? require('./game-new-n8.js') : root.CMGameNewN8).PORTS);
  Object.assign(PORTS, (node ? require('./game-new-n11.js') : root.CMGameNewN11).PORTS);
  Object.assign(PORTS, (node ? require('./game-new-n2.js') : root.CMGameNewN2).PORTS);
  Object.assign(PORTS, (node ? require('./game-new-n5.js') : root.CMGameNewN5).PORTS);
  Object.assign(PORTS, (node ? require('./game-new-n10.js') : root.CMGameNewN10).PORTS);
  Object.assign(PORTS, (node ? require('./game-new-n1.js') : root.CMGameNewN1).PORTS);
  Object.assign(PORTS, (node ? require('./game-new-n12.js') : root.CMGameNewN12).PORTS);
  Object.assign(PORTS, (node ? require('./game-new-n4.js') : root.CMGameNewN4).PORTS);
  Object.assign(PORTS, (node ? require('./game-new-n7.js') : root.CMGameNewN7).PORTS);
  Object.assign(PORTS, (node ? require('./game-day-sea.js') : root.CMGameDaySea).PORTS);
  Object.assign(PORTS, (node ? require('./game-day-se2.js') : root.CMGameDaySe2).PORTS);
  Object.assign(PORTS, (node ? require('./game-day-se3.js') : root.CMGameDaySe3).PORTS);
  Object.assign(PORTS, (node ? require('./game-day-yr1.js') : root.CMGameDayYr1).PORTS);
  Object.assign(PORTS, (node ? require('./game-day-yr2.js') : root.CMGameDayYr2).PORTS);
  Object.assign(PORTS, (node ? require('./game-day-wa1.js') : root.CMGameDayWa1).PORTS);
  Object.assign(PORTS, (node ? require('./game-day-wa2.js') : root.CMGameDayWa2).PORTS);
  Object.assign(PORTS, (node ? require('./game-day-wa3.js') : root.CMGameDayWa3).PORTS);
  Object.assign(PORTS, (node ? require('./game-day-wa4.js') : root.CMGameDayWa4).PORTS);
  Object.assign(PORTS, (node ? require('./game-day-lin.js') : root.CMGameDayLin).PORTS);
  Object.assign(PORTS, (node ? require('./game-day-hum.js') : root.CMGameDayHum).PORTS);
  Object.assign(PORTS, (node ? require('./game-day-msg.js') : root.CMGameDayMsg).PORTS);
  Object.assign(PORTS, (node ? require('./game-day-use.js') : root.CMGameDayUse).PORTS);
  Object.assign(PORTS, (node ? require('./game-day-txt.js') : root.CMGameDayTxt).PORTS);
  Object.assign(PORTS, (node ? require('./game-day-tx2.js') : root.CMGameDayTx2).PORTS);
  Object.assign(PORTS, (node ? require('./game-new-n6.js') : root.CMGameNewN6).PORTS);

  // 007b2580 (W1-Z3) FIXTURE vf3: a copy of the fixture: 100 bytes from
  // new (009740c0), built by 007b24f0, then all 25 dwords copied over from
  // this (rep movsd; vftable and inner dates included). A failed new copies
  // to address 0 (a fault in the original too). Not run in save 222.
  function fixtureCopy(R, o) {
    const m = R.m;
    const E = R.sp;
    saveReg(R, E - 4, 'esi'); saveReg(R, E - 8, 'edi');
    m.w32(u32(E - 0xc), 100);
    const q = callIn(R, E - 0x10, 0x007b258b, { esi: u32(o) }, () => R.call(0x009740c0, 0, 100));
    if (q === 0) throw new Error('007b2580: new failed, the original copies to address 0');
    const p = u32(callIn(R, E - 0xc, 0x007b2599, { esi: u32(o) }, () => R.call(0x007b24f0, q)));
    for (let k = 0; k < 100; k += 4) m.w32(u32(p + k), m.u32(u32(o + k)));
    return p;
  }

  const api = { PORTS, textPorts, vecCtor, vecDtor };
  if (node && module.exports) module.exports = api;
  else root.CMGameLoad = api;
})(this);
