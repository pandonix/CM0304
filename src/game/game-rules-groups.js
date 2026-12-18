// W1-J2: the rule-group load (RULE_GROUP_MANAGER::load_rule_groups 007b0730)
// and its own steps, ported from cm0304.exe 4.1.5: the competition
// manager's constructor (007d5000), the per-group competition setup
// (007a6990) and the link pass over the loaded competition data (00730ae0).
// Compared with the original step by step (copy/game-oracle/steps/222)
// and call by call (tools/game-oracle/w1j2_trace.py,
// src/test/game-dbj2.test.js).
//
// A port is fn(R, ecx, ...stack arguments), as in game-rt.js. `E` is the
// port's entry esp (R.sp when it is called: the return-address slot);
// callees are entered with R.sp at the original's esp for that call (`at`
// / `vat` of game-rules-base.js), so stack locals whose address is passed
// sit where the original keeps them. SEH frames are not written (the
// thread block is not compared).
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const B = node ? require('./game-rules-base.js') : root.CMGameRulesBase;
  const { at, vat } = B;

  const u32 = v => v >>> 0;
  const i8 = v => (v << 24) >> 24;
  const i16 = v => (v << 16) >> 16;

  const P = {};
  const SPEC = {};
  // def(addr, stack args, return width, fn): SPEC feeds the trace checks
  // (keepDead: the port reads stack bytes below its entry esp that it did
  // not write, as the original does; a single-call check keeps the
  // original's bytes there)
  function def(addr, args, ret, fn, extra) {
    P[addr] = fn;
    SPEC[addr] = Object.assign({ args, ret }, extra || {});
  }

  const QSORT = 0x00a4010e, BSEARCH = 0x00a400a6, BY_ID = 0x0071d170;
  const POOLS = 0x00d54da4;

  // -- small methods -----------------------------------------------------------------
  // 00401860: a virtual method answering 0 (al)
  def(0x00401860, 0, 'u8', () => 0);
  // 007ed390: a virtual method answering 1 (al)
  def(0x007ed390, 0, 'u8', () => 1);

  // -- the object pool's free (cdecl: slot, size) --------------------------------------
  // 0071d2d0: give a slot back to the pool for its size (the pool table of
  // game-db-pool.js): the slot is marked (+0 = 1, +4 = 0), then pushed on
  // the free list (+4 = old head); free count + 1, used count - 1. When no
  // slot is used any more the pool releases all its pages (0071d270, a tail
  // jump). A null slot faults in the original (it writes through 0 + 4).
  def(0x0071d2d0, 2, null, (R, _c, p, size) => {
    const m = R.m;
    const pool = m.u32(u32(m.u32(POOLS) + 4 * u32(size)));
    if (u32(p) === 0) throw new Error('0071d2d0: null slot (the original faults)');
    m.w32(p, 1);
    m.w32(p + 4, 0);
    m.w32(p + 4, m.u32(pool + 0x18));
    m.w32(pool + 0x18, p);
    m.w32(pool + 0x1c, u32(m.u32(pool + 0x1c) + 1));
    const used = u32(m.u32(pool + 0x20) - 1);
    m.w32(pool + 0x20, used);
    if (used === 0) releasePages(R, pool);
  });
  // 0071d270 (no ledger row: reached only by the tail jump above; save 222
  // never empties a pool): while the page list (+4/+8) is not empty, the
  // last page (vf +0x20 at count - 1, a pointer to the page pointer) is
  // freed (009740b0) and removed (vf +0x10: index, 0, 1); then the free
  // list, free count and used count are cleared.
  function releasePages(R, pool) {
    const m = R.m;
    const E = R.sp;
    while (m.u32(pool + 8) !== 0) {
      const last = u32(m.u32(pool + 8) - 1);
      const slot = vat(R, E - 0x10, pool, 0x20, last);
      at(R, E - 0x10, 0x009740b0, 0, m.u32(slot));
      vat(R, E - 0x18, pool, 0x10, last, 0, 1);
    }
    m.w32(pool + 0x18, 0);
    m.w32(pool + 0x1c, 0);
    m.w32(pool + 0x20, 0);
  }

  // -- COMP (0x68-byte pool object) ----------------------------------------------------
  // 00401890 (COMP vf0): the destructor 004017f0, then with flag bit 0 the
  // slot goes back to the pool (0071d2d0, size 0x68). Returns this.
  def(0x00401890, 1, 'u32', (R, ecx, flag) => {
    const E = R.sp;
    at(R, E - 8, 0x004017f0, ecx);
    if (flag & 1) at(R, E - 0x10, 0x0071d2d0, 0, ecx, 0x68);
    return u32(ecx);
  });

  // 0072b110: copy a competition's loaded fields from src into this: three
  // strings (+0x38, +0x18, +0x28 by 0097ab00), bytes +0x24 / +0x34 / +0x44 /
  // +0x62, words +0x48..+0x5c, +0x50, +0x10, +0x14, u16 +0x60; byte +0x63
  // only when this one's is 0.
  def(0x0072b110, 1, null, (R, ecx, src) => {
    const m = R.m, E = R.sp;
    const d = u32(ecx), s = u32(src);
    at(R, E - 0x10, 0x0097ab00, d + 0x38, s + 0x38);
    at(R, E - 0x10, 0x0097ab00, d + 0x18, s + 0x18);
    m.w8(d + 0x24, m.u8(s + 0x24));
    at(R, E - 0x10, 0x0097ab00, d + 0x28, s + 0x28);
    m.w8(d + 0x34, m.u8(s + 0x34));
    m.w8(d + 0x44, m.u8(s + 0x44));
    for (const o of [0x48, 0x4c, 0x54, 0x58, 0x5c]) m.w32(d + o, m.u32(s + o));
    m.w16(d + 0x60, m.u16(s + 0x60));
    m.w8(d + 0x62, m.u8(s + 0x62));
    m.w32(d + 0x50, m.u32(s + 0x50));
    m.w32(d + 0x10, m.u32(s + 0x10));
    m.w32(d + 0x14, m.u32(s + 0x14));
    if (m.u8(d + 0x63) === 0) m.w8(d + 0x63, m.u8(s + 0x63));
  });

  // -- 00730ae0: link pass after the competition data is loaded ----------------------
  // ecx: the database; list: the loaded competitions (array: +4 block, +8
  // count); relink (byte): when set, the list is sorted by id (qsort,
  // 0071d170) and every competition pointer held in the tables below is
  // replaced by the list's competition with the same id (bsearch):
  //   table +0x14: items whose vf +0x1c says yes, field +0x138;
  //   table +0x64: fields +0x30, +0x40, +0x38, +0x34, +0x88, +0x90;
  //   table +0x6c: field +0x10;  table +0x0c: field +0x38.
  // (A table is a pointer to a pointer to the array object; an index past
  // the count gives item 0, which faults in the original.) Then, either
  // way, each list item looks up its id in the competition container
  // (+0x18, 00404230); when found, the item takes the found one's fields
  // (0072b110), goes into the container's array at the found one's index
  // (vf +0xc, dropping the old object), and takes that index (+8).
  // Returns the list's count. The loop counter of the second table lives
  // in the relink argument's stack slot, as in the original.
  def(0x00730ae0, 2, 'u32', (R, ecx, list, relink) => {
    const m = R.m, E = R.sp;
    const db = u32(ecx);
    list = u32(list);
    const S = E - 0x14;                          // esp after the prologue
    const remap = field => {
      if (m.u32(field) === 0) return;
      const arr = m.u32(list + 4);
      if (arr === 0) return;
      const r = at(R, S - 0x18, BSEARCH, 0, field, arr, m.u32(list + 8), 4, BY_ID);
      if (u32(r) !== 0) m.w32(field, m.u32(r));
    };
    const item = (tbl, i) => {
      const a = m.u32(m.u32(db + tbl));
      if ((i | 0) < m.i32(a + 8)) return u32(vat(R, S - 8, a, 0x24, i));
      return 0;
    };
    const count = tbl => m.i32(m.u32(m.u32(db + tbl)) + 8);
    if (relink & 0xff) {
      const arr = m.u32(list + 4);
      if (arr !== 0 && m.i32(list + 8) >= 2) at(R, S - 0x14, QSORT, 0, arr, m.u32(list + 8), 4, BY_ID);
      for (let i = 0; i < count(0x14); i++) {
        const it = item(0x14, i);
        if (u32(vat(R, S - 4, it, 0x1c)) & 0xff) remap(it + 0x138);
      }
      for (let i = 0; i < count(0x64); i++) {
        m.w32(E + 8, i);
        const it = item(0x64, i);
        for (const o of [0x30, 0x40, 0x38, 0x34, 0x88, 0x90]) remap(it + o);
        i = m.i32(E + 8);
      }
      for (let i = 0; i < count(0x6c); i++) remap(item(0x6c, i) + 0x10);
      for (let i = 0; i < count(0x0c); i++) remap(item(0x0c, i) + 0x38);
    }
    for (let i = 0; i < m.i32(list + 8); i++) {
      const it = u32(vat(R, S - 8, list, 0x24, i));
      const found = u32(at(R, S - 8, 0x00404230, m.u32(db + 0x18), m.u32(it + 4)));
      if (found === 0) continue;
      at(R, S - 8, 0x0072b110, it, found);
      const idx = m.u32(found + 8);
      vat(R, S - 0x10, m.u32(m.u32(db + 0x18)), 0xc, it, idx, 1);
      m.w32(it + 8, idx);
    }
    return m.u32(list + 8);
  });


  // -- SEH frames ------------------------------------------------------------------------
  // Ports of functions that open an SEH frame write it where the original
  // does (state -1 at E - 4, the handler at E - 8, the previous chain head
  // at E - 0xc) and link it at fs:[0] while they run: later code reads
  // stack bytes these pushes leave behind (007d6d40's by-value record).
  const TEB = 0x0efe0000;
  function seh(addr, handler, fn) {
    return (R, ...a) => {
      const m = R.m, E = R.sp;
      const reg = u32(E - 0xc);
      m.w32(reg + 8, 0xffffffff);
      m.w32(reg + 4, handler);
      m.w32(reg, m.u32(TEB));
      m.w32(TEB, reg);
      try { return fn(R, ...a); } finally { m.w32(TEB, m.u32(reg)); }
    };
  }

  // -- callee-saved registers ----------------------------------------------------------
  // The values of ebx / ebp / esi where a port knows what the original
  // holds in them (null: unknown), for the ports that write their entry
  // pushes (stack residue later read by 007d6d40).
  const REGS = { ebx: null, ebp: null, esi: null };
  function withRegs(v, f) {
    const old = Object.assign({}, REGS);
    Object.assign(REGS, v);
    try { return f(); } finally { Object.assign(REGS, old); }
  }

  // -- competition objects (ACTUAL_COMP) ------------------------------------------------
  // 007bb480: the base constructor (id, type, n): the competition base
  // 0072bbd0 with the id, the ACTUAL_COMP vftables, empty date lists and
  // dates (vftable 00ab53bc, year 0x76c), byte fields -1 / 0 / 1, +0x8d the
  // type, +0x98 n, +0x99 3 for type 2 and 0 for type 3; then the reset
  // 007ba6d0.
  def(0x007bb480, 3, 'u32', seh(0x007bb480, 0x00a7a03f, (R, ecx, id, type, n) => {
    const m = R.m, E = R.sp, t = u32(ecx);
    m.w32(E - 0x10, t);
    at(R, E - 0x20, 0x0072bbd0, t, id);
    m.w32(t, 0xc218c4);
    m.w32(t + 0xc, 0xc218b4);
    m.w32(E - 4, 0);
    m.w32(t + 0x74, 0); m.w8(t + 0x78, 0); m.w32(t + 0x70, 0xc217b0);
    m.w32(t + 0xa4, 0); m.w32(t + 0xa8, 0); m.w32(t + 0xac, 0); m.w16(t + 0xa0, 0);
    m.w32(t + 0xb8, 0xaf2bc0); m.w32(t + 0xbc, 0); m.w16(t + 0xc0, 0);
    m.w32(t + 0xc4, 0xaf2bc0); m.w32(t + 0xc8, 0); m.w16(t + 0xcc, 0);
    m.w8(E - 4, 4);
    at(R, E - 0x1c, 0x0097ac30, t + 0xd8);
    m.w32(t + 0xe4, 0xab53bc); m.w16(t + 0xea, 0x76c); m.w16(t + 0xe8, 0);
    m.w32(t + 0xf0, 0); m.w16(t + 0xf4, 0); m.w16(t + 0xf8, 0); m.w32(t + 0xec, 0xc21884);
    for (const o of [0xfc, 0x104, 0x10c, 0x114]) {
      m.w32(t + o, 0xab53bc); m.w16(t + o + 6, 0x76c); m.w16(t + o + 4, 0);
    }
    m.w8(t + 0x6b, 0xff); m.w8(t + 0x6c, 0xff); m.w8(t + 0x6d, 0xff); m.w8(t + 0x6e, 0xff);
    m.w16(t + 0x94, 0xffff);
    m.w8(E - 4, 0xb);
    m.w8(t + 0x97, 0); m.w16(t + 0x7c, 0); m.w8(t + 0x89, 1); m.w16(t + 0x8a, 0x7cf);
    m.w32(t + 0x90, 0); m.w32(t + 0xb0, 0); m.w8(t + 0x6a, 0); m.w8(t + 0x68, 0); m.w8(t + 0x69, 0);
    m.w32(t + 0x80, 0); m.w16(t + 0xd2, 0xfffe); m.w8(t + 0x8d, type);
    m.w8(t + 0x8c, 0); m.w8(t + 0x98, n);
    m.w32(t + 0x84, 0); m.w32(t + 0x9c, 0); m.w8(t + 0xb4, 1); m.w8(t + 0xd0, 0); m.w8(t + 0xd4, 0);
    m.w8(t + 0xd6, 1); m.w16(t + 0xea, 0x76c); m.w16(t + 0xe8, 0);
    const ty = m.u8(t + 0x8d);
    m.w8(t + 0xd5, 0);
    if (ty === 2) m.w8(t + 0x99, 3);
    else if (ty === 3) m.w8(t + 0x99, 0);
    withRegs({ ebx: 0, esi: t }, () => at(R, E - 0x1c, 0x007ba6d0, t));
    return t;
  }));

  // 007ba6d0: reset a competition: the stage objects at +0x90 (007f0e20)
  // and +0x84 (007c3bb0, 1) when present, the two date lists +0xc4 / +0x70
  // emptied (vf +0x18 with 1, 1), flags cleared, the fixture list +0xa0
  // (007b0af0), and when vf +0x44 says so the competition is taken out of
  // the rule records (0080e1c0); the list at +0xec (u16 count +0xf4) is
  // walked from the end: an item whose byte +5 is set is removed (vf +0x10:
  // index, 1, 1), otherwise the byte is set; the four dates' years 0x76c.
  // Its entry pushes (ebx, ebp, esi) are written where the original keeps
  // them when their values are known (REGS: set by the callers that know
  // them): 007d6d40's by-value record later picks up three of these bytes.
  def(0x007ba6d0, 0, null, (R, ecx) => {
    const m = R.m, E = R.sp, t = u32(ecx);
    for (const [o, r] of [[4, 'ebx'], [8, 'ebp'], [0xc, 'esi']]) if (REGS[r] !== null) m.w32(E - o, REGS[r]);
    if (m.u32(t + 0x90) !== 0) at(R, E - 0x18, 0x007f0e20, m.u32(t + 0x90), t);
    if (m.u32(t + 0x84) !== 0) at(R, E - 0x18, 0x007c3bb0, m.u32(t + 0x84), 1);
    vat(R, E - 0x1c, t + 0xc4, 0x18, 1, 1);
    m.w8(t + 0x88, 0); m.w8(t + 0x8c, 0); m.w8(t + 0xd0, 0);
    m.w16(t + 0xea, 0x76c); m.w16(t + 0xe8, 0);
    m.w8(t + 0xd5, 0);
    vat(R, E - 0x1c, t + 0x70, 0x18, 1, 1);
    at(R, E - 0x14, 0x007b0af0, t + 0xa0);
    if (u32(vat(R, E - 0x14, t, 0x44)) & 0xff) at(R, E - 0x18, 0x0080e1c0, t, t);
    let di = (m.u16(t + 0xf4) - 1) & 0xffff;
    while (i16(di) > -1) {
      const it = u32(vat(R, E - 0x18, t + 0xec, 0x24, di));
      if (m.u8(it + 5) !== 0) vat(R, E - 0x20, t + 0xec, 0x10, di, 1, 1);
      else m.w8(it + 5, 1);
      di = (di - 1) & 0xffff;
    }
    for (const o of [0x100, 0x108, 0x110, 0x118]) { m.w16(t + o + 2, 0x76c); m.w16(t + o, 0); }
  });

  // ACTUAL_COMP vf17 / vf19 / vf20: the type (+0x8d) is one of 6, 7, 10,
  // 11 / one of 6, 10 / 12
  def(0x007bb760, 0, 'u32', (R, ecx) => { const a = R.m.u8(ecx + 0x8d); return (a === 6 || a === 7 || a === 0xa || a === 0xb) ? 1 : 0; });
  def(0x007bb7a0, 0, 'u32', (R, ecx) => { const a = R.m.u8(ecx + 0x8d); return (a === 6 || a === 0xa) ? 1 : 0; });
  def(0x007bb7c0, 0, 'u32', (R, ecx) => (R.m.u8(ecx + 0x8d) === 0xc ? 1 : 0));
  // ACTUAL_COMP vf21: vf +0x4c or vf +0x50 says yes, or the type is 13
  def(0x007bb7d0, 0, 'u32', (R, ecx) => {
    const E = R.sp, t = u32(ecx);
    if (u32(vat(R, E - 8, t, 0x4c)) & 0xff) return 1;
    if (u32(vat(R, E - 8, t, 0x50)) & 0xff) return 1;
    return R.m.u8(t + 0x8d) === 0xd ? 1 : 0;
  });

  // 007b4c20: +0xd4 = k; a competition that vf +0x54 says needs one and has
  // no number yet (+0xd2 < 0) takes the next from the global counter
  def(0x007b4c20, 1, null, (R, ecx, k) => {
    const m = R.m, E = R.sp, t = u32(ecx);
    m.w8(t + 0xd4, k);
    if (!(u32(vat(R, E - 8, t, 0x54)) & 0xff)) return;
    if (i16(m.u16(t + 0xd2)) >= 0) return;
    const c = m.u16(0x00d5546c);
    m.w16(0x00d5546c, c + 1);
    m.w16(t + 0xd2, c);
  });

  // 0080e1c0 (cdecl: comp): in every rule record of the global manager
  // (00d54ef4: the first [+0x14] from the array at +0xc, the rest from the
  // array the manager's first word points at), each entry of the record's
  // list +0x58 (i8 count +0x60) that refers to comp at +0x30 is cleared.
  // The entry index is passed as a whole dword whose upper bytes are what
  // the caller's ecx left in this frame's first slot, as in the original.
  def(0x0080e1c0, 1, null, (R, ecx, comp) => {
    const m = R.m, E = R.sp;
    m.w32(E - 4, ecx);
    const MGR = 0x00d54ef4;
    let edx = m.u32(MGR);
    let eax = m.i32(m.u32(edx) + 8);
    for (let i = 0; i < eax; ) {
      let rec;
      if (i === -1) rec = 0;
      else if (i < m.i32(edx + 0x14)) rec = u32(vat(R, E - 0x1c, edx + 0xc, 0x24, i));
      else if (i < eax) rec = u32(vat(R, E - 0x1c, m.u32(edx), 0x24, i));
      else rec = 0;
      let bl = 0;
      m.w8(E - 4, bl);
      if (i8(m.u8(rec + 0x60)) > 0) {
        do {
          const e = i8(bl) < i8(m.u8(rec + 0x60)) ? u32(vat(R, E - 0x1c, rec + 0x58, 0x24, m.u32(E - 4))) : 0;
          if (m.u32(e + 0x30) === u32(comp)) m.w32(e + 0x30, 0);
          bl = (bl + 1) & 0xff;
          m.w8(E - 4, bl);
        } while (i8(bl) < i8(m.u8(rec + 0x60)));
      }
      edx = m.u32(MGR);
      eax = m.i32(m.u32(edx) + 8);
      i++;
    }
  });

  // 00453180: append p to the pointer array at ecx (+4 block, +8 count),
  // reallocating to count + 1 (00401050); the new index
  def(0x00453180, 1, 'u32', (R, ecx, p) => {
    const m = R.m, E = R.sp, a = u32(ecx);
    const blk = at(R, E - 0x10, 0x00401050, 0x00eecc70, m.u32(a + 4), u32((m.u32(a + 8) + 1) << 2));
    m.w32(a + 4, blk);
    m.w32(u32(blk + 4 * m.u32(a + 8)), p);
    const n = u32(m.u32(a + 8) + 1);
    m.w32(a + 8, n);
    return u32(n - 1);
  });

  // 006c8ee0 (p, i8 index, _): set slot i of the pointer array at ecx (+4
  // block, i8 count +8), growing it to i + 1 (new slots 0) when i is past
  // the end
  def(0x006c8ee0, 3, null, (R, ecx, p, idx) => {
    const m = R.m, E = R.sp, a = u32(ecx);
    const b = idx & 0xff;
    if (i8(b) < i8(m.u8(a + 8))) { m.w32(u32(m.u32(a + 4) + 4 * i8(b)), p); return; }
    const nb = (b + 1) & 0xff;
    const n = i8(nb);
    const blk = at(R, E - 0x1c, 0x00401050, 0x00eecc70, m.u32(a + 4), u32(n * 4));
    const old = i8(m.u8(a + 8));
    m.w32(a + 4, blk);
    for (let k = 0; k < u32(n - old); k++) m.w32(u32(blk + 4 * (old + k)), 0);
    m.w32(u32(m.u32(a + 4) + 4 * i8(m.u8(E + 8))), p);
    m.w8(a + 8, nb);
  });

  // -- the fixture-group record list (global array at 00d25c38: +4 block of
  // 0x10-byte records, i8 count +8) --------------------------------------------------
  // 007d6bf0 (vf7): record i (i8), or 0 outside
  def(0x007d6bf0, 1, 'u32', (R, ecx, i) => {
    const m = R.m, b = i8(i & 0xff);
    if (b < 0 || b >= i8(m.u8(ecx + 8))) return 0;
    return u32(m.u32(ecx + 4) + (b << 4));
  });
  // 007d6840 (vf1): append the 0x10-byte record passed by value (on the
  // stack above the return address: E + 4 .. E + 0x14) after growing the
  // block to count + 1 records; al = the new index (the upper bytes of eax
  // are those of the record's third dword, as in the original)
  def(0x007d6840, 4, 'u8', seh(0x007d6840, 0x00a7b408, (R, ecx) => {
    const m = R.m, E = R.sp, a = u32(ecx);
    const n = i8((m.u8(a + 8) + 1) & 0xff);
    m.w32(E - 4, 0);
    const blk = at(R, E - 0x1c, 0x00401050, 0x00eecc70, m.u32(a + 4), u32(n << 4));
    m.w32(a + 4, blk);
    const e = u32((i8(m.u8(a + 8)) << 4) + blk);
    m.w32(e, m.u32(E + 4)); m.w32(e + 4, m.u32(E + 8)); m.w32(e + 8, m.u32(E + 0xc)); m.w32(e + 0xc, m.u32(E + 0x10));
    const c = (m.u8(a + 8) + 1) & 0xff;
    m.w8(a + 8, c);
    return u32((m.u32(E + 0xc) & ~0xff) | ((c - 1) & 0xff));
  }));
  // 007d6d40 (b, p1, p2): the index of the record (b, p1, p2) in the list
  // at 00d25c38, appending it when missing (007d6840, the record built on
  // the stack: vftable, byte b, p1, p2; the three bytes after b are
  // whatever the stack held there). For a new record: with b = 0 the index
  // goes to 00d25c34; with b != 0 and p1 = p2 = 0 to 00d25c35.
  def(0x007d6d40, 3, 'u8', seh(0x007d6d40, 0x00a7b428, (R, ecx, b, p1, p2) => {
    const m = R.m, E = R.sp, LIST = 0x00d25c38;
    const bl = b & 0xff;
    p1 = u32(p1); p2 = u32(p2);
    m.w32(E - 0x1c, 0xc2638c);
    m.w32(E - 4, 0);
    m.w8(E - 0x20, 0);
    if (i8(m.u8(LIST + 8)) > 0) {
      do {
        const r = u32(vat(R, E - 0x34, LIST, 0x1c, m.u32(E - 0x20)));
        if (m.u8(r + 4) === bl && m.u32(r + 8) === p1 && m.u32(r + 0xc) === p2) {
          return u32((r & ~0xff) | m.u8(E - 0x20));
        }
        m.w8(E - 0x20, (m.u8(E - 0x20) + 1) & 0xff);
      } while (i8(m.u8(E - 0x20)) < i8(m.u8(LIST + 8)));
    }
    const s = u32(E - 0x3c);
    m.w32(s, 0xab534c);
    m.w8(E - 0x18, bl); m.w32(E - 0x14, p1); m.w32(E - 0x10, p2);
    m.w32(E + 4, s);
    m.w32(s, 0xc2638c); m.w8(s + 4, bl); m.w32(s + 8, p1); m.w32(s + 0xc, p2);
    const r = u32(at(R, E - 0x40, 0x007d6840, LIST));
    if (bl === 0) m.w8(0x00d25c34, r);
    else if (p1 === 0 && p2 === 0) m.w8(0x00d25c35, r);
    return r;
  }), { keepDead: true });

  // -- the per-group competition setup -----------------------------------------------
  // 007a6990 (ecx: the rule group; sink: an object told of every
  // competition, vf +4, or 0): when the group has its flag +0x14, its
  // nation's setup function is looked up by name (007a6020; none: 0) and
  // called (cdecl: group, byte +6 of the group's +0x28 record); then the
  // group's fixture-group record (byte: +0x2d neither 0 nor 1, +0xc, +0x10)
  // is found or added (007ce5c0 passes it through, 007d6d40) and its index
  // goes to +0x2c. Then every competition of the group (i8 count +8, vf
  // +0x24) and, for those whose vf +0x20 says so, each of its stages (i8
  // count +0x124, list +0x11c) is told the group (+0x80), the sink, and a
  // stage its parent (+0x11c) and the parent's byte +0x98. The loop
  // counters are bytes in this frame passed as whole dwords (their upper
  // bytes are the stack's), as in the original. al = 1 (0 when the setup
  // function is missing).
  def(0x007a6990, 1, 'u8', seh(0x007a6990, 0x00a78938, (R, ecx, sink) => withRegs({ ebp: u32(ecx) }, () => {
    const m = R.m, E = R.sp, g = u32(ecx);
    const esi = u32(at(R, E - 0x30, 0x009824d0, 0, m.u8(0x00d0d30c)));
    const STR = u32(E - 0x18);
    at(R, E - 0x2c, 0x0097ac30, STR);
    m.w32(E - 4, 0);
    if (m.u8(g + 0x14) !== 0) {
      const fn = u32(at(R, E - 0x30, 0x007a6020, g, 0x00c1ee78));
      if (fn === 0) {
        m.w32(E - 4, 0xffffffff);
        at(R, E - 0x2c, 0x0097acb0, STR);
        return 0;
      }
      B.pat(R, E - 0x34, fn, g, m.u8(m.u32(g + 0x28) + 6));
      const al = m.u8(g + 0x2d);
      m.w8(E - 0x20, al !== 0 && al !== 1 ? 1 : 0);
      const r = u32(at(R, E - 0x38, 0x007ce5c0, m.u32(esi + 8), m.u32(E - 0x20), m.u32(g + 0xc), m.u32(g + 0x10)));
      m.w8(g + 0x2c, at(R, E - 0x38, 0x007d6d40, r, m.u32(E - 0x20), m.u32(g + 0xc), m.u32(g + 0x10)));
    }
    m.w8(E - 0x20, 0);
    if (i8(m.u8(g + 8)) > 0) {
      do {
        const c = u32(vat(R, E - 0x38, g, 0x24, m.u32(E - 0x20)));
        if (u32(sink) !== 0) vat(R, E - 0x38, sink, 4, c);
        m.w32(c + 0x80, g);
        if (u32(vat(R, E - 0x34, c, 0x20)) & 0xff) {
          let bl = 0;
          m.w8(E - 0x1c, bl);
          if (i8(m.u8(c + 0x124)) > 0) {
            do {
              const s = u32(vat(R, E - 0x38, c + 0x11c, 0x24, m.u32(E - 0x1c)));
              if (u32(sink) !== 0) vat(R, E - 0x38, sink, 4, s);
              m.w32(s + 0x80, g);
              m.w32(s + 0x11c, c);
              m.w8(s + 0x98, m.u8(c + 0x98));
              bl = (bl + 1) & 0xff;
              m.w8(E - 0x1c, bl);
            } while (i8(bl) < i8(m.u8(c + 0x124)));
          }
        }
        m.w8(E - 0x20, (m.u8(E - 0x20) + 1) & 0xff);
      } while (i8(m.u8(E - 0x20)) < i8(m.u8(g + 8)));
    }
    m.w32(E - 4, 0xffffffff);
    const x = u32(at(R, E - 0x2c, 0x0097acb0, STR));
    return u32((x & ~0xff) | 1);
  })));

  // a pool slot of `size` made into a competition by `ctor` and added to
  // the group (vf +4); the shape every setup function below repeats
  // (sp: the setup's esp before the push of the size)
  function addComp(R, sp, g, size, ctor) {
    const p = u32(at(R, sp - 8, 0x0071d440, 0, size));
    if (!p) throw new Error('the pool returned 0');
    const c = u32(at(R, sp - 4, ctor, p));
    if (!c) throw new Error('the constructor returned 0');
    vat(R, sp - 8, g, 4, c);
  }

  // 0089cd90 (wwclub_setup_comps, cdecl: group): one competition (0089cd50,
  // 0x11c bytes), only when nation 6's or nation 3's +0x5c is set (004570d0
  // on the nation container 00d54ee4)
  def(0x0089cd90, 1, null, (R, _c, g) => {
    const m = R.m, E = R.sp;
    const NATIONS = m.u32(0x00d54ee4);
    if (m.u8(u32(at(R, E - 8, 0x004570d0, NATIONS, 6)) + 0x5c) === 0
      && m.u8(u32(at(R, E - 8, 0x004570d0, m.u32(0x00d54ee4), 3)) + 0x5c) === 0) return;
    const p = u32(at(R, E - 8, 0x0071d440, 0, 0x11c));
    const c = p ? u32(at(R, E - 4, 0x0089cd50, p)) : 0;
    vat(R, E - 8, u32(g), 4, c);
  });

  // 0088cf20 (ita_setup_comps, cdecl: group, level): six competitions, and
  // two more when level (i8) >= 2 (0088a5d0, 0088ca10: no ledger rows,
  // never run on save 222; not ported)
  def(0x0088cf20, 2, null, (R, _c, g, level) => {
    const E = R.sp, S = E - 4;
    g = u32(g);
    addComp(R, S, g, 0x11c, 0x0088a0b0);
    addComp(R, S, g, 0x11c, 0x0088a390);
    addComp(R, S, g, 0x128, 0x0088b420);
    addComp(R, S, g, 0x128, 0x0088b790);
    addComp(R, S, g, 0x13c, 0x0088be20);
    addComp(R, S, g, 0x11c, 0x0088a620);
    if (i8(R.m.u8(E + 8)) < 2) return;
    addComp(R, S, g, 0x11c, 0x0088a5d0);
    addComp(R, S, g, 0x13c, 0x0088ca10);
  });

  // 008bbde0 (id, which): the stage record with this id (004b7770 on the
  // container 00d54ed8); which 0..3 copies its +0x24 / +0x24 / +0x28 /
  // +0x28 to +0x120 / +0x124 / +0x128 / +0x12c (a jump table); else
  // nothing
  def(0x008bbde0, 2, null, (R, ecx, id, which) => {
    const m = R.m, E = R.sp, t = u32(ecx);
    const r = u32(at(R, E - 0xc, 0x004b7770, m.u32(0x00d54ed8), id));
    if (!r) return;
    const w = i8(which & 0xff);
    if (u32(w) > 3) return;
    const SRC = [0x24, 0x24, 0x28, 0x28];
    m.w32(t + 0x120 + 4 * w, m.u32(r + SRC[w]));
  });

  // 0088adf0 (id): a stage competition (008bbac0: id, 1), its vftables and
  // bytes, 007b4c20 with 3, then for id 0x22 / 0x23 the stage record 0x229
  // with which = 1 / 0 (008bbde0)
  def(0x0088adf0, 1, 'u32', seh(0x0088adf0, 0x00a84748, (R, ecx, id) => {
    const m = R.m, E = R.sp, t = u32(ecx);
    id = u32(id);
    m.w32(E - 0x10, t);
    at(R, E - 0x24, 0x008bbac0, t, id, 1);
    m.w32(E - 4, 0);
    m.w32(t, 0xc3d154); m.w32(t + 0xc, 0xc3d144);
    m.w8(t + 0x6b, 7); m.w8(t + 0x6c, 0); m.w8(t + 0x6d, 5); m.w8(t + 0x6e, 1);
    m.w8(t + 0x68, 0); m.w8(t + 0x69, 3);
    at(R, E - 0x20, 0x007b4c20, t, 3);
    if (id === 0x22) at(R, E - 0x24, 0x008bbde0, t, 0x229, 1);
    else if (id === 0x23) at(R, E - 0x24, 0x008bbde0, t, 0x229, 0);
    return t;
  }));

  // a stage competition built in a group's stage list (the shape of
  // 0088b420 / 0088b790): 008bbac0 (id, 1), vftables `vt`, bytes, 007b4c20
  // with 3, then the stage records `recs` [(record id, which), ...]
  function stageComp(R, S, id, vt, recs) {
    const m = R.m;
    const p = u32(at(R, S - 8, 0x0071d440, 0, 0x130));
    if (!p) return 0;
    at(R, S - 0xc, 0x008bbac0, p, id, 1);
    m.w32(p, vt); m.w32(p + 0xc, vt - 0x10);
    m.w8(p + 0x6b, 7); m.w8(p + 0x6c, 0); m.w8(p + 0x6d, 5); m.w8(p + 0x6e, 1);
    m.w8(p + 0x68, 0); m.w8(p + 0x69, 3);
    at(R, S - 8, 0x007b4c20, p, 3);
    for (const [rid, w] of recs) at(R, S - 0xc, 0x008bbde0, p, rid, w);
    return p;
  }
  // the group-with-stages constructor shared by 0088b420 and 0088b790:
  // 007bb480 (id, 1, n), the stage list at +0x11c (vftable 00c2914c, +4 0,
  // +8 0), vftables, bytes, 007b4c20 with 0
  function stagedBase(R, E, t, id, n, vt, vtc) {
    const m = R.m;
    m.w32(E - 0x14, t);
    at(R, E - 0x34, 0x007bb480, t, id, 1, n);
    const L = u32(t + 0x11c);
    m.w32(L, 0xc2914c); m.w32(L + 4, 0); m.w8(L + 8, 0);
    m.w32(E - 4, 0);
    m.w32(t, vt); m.w32(t + 0xc, vtc);
    m.w8(t + 0x6b, 8); m.w8(t + 0x6c, 0); m.w8(t + 0x6d, 5); m.w8(t + 0x6e, 1);
    at(R, E - 0x2c, 0x007b4c20, t, 0);
    return L;
  }
  // 0088b420: a group with two stages: 0088adf0 (0x22) at 0 and a stage
  // 0x23 (record 0x229, which 0) at 1 (the list's vf +0xc: item, index, 1)
  def(0x0088b420, 0, 'u32', seh(0x0088b420, 0x00a847d4, (R, ecx) => {
    const m = R.m, E = R.sp, t = u32(ecx), S = E - 0x24;
    const L = stagedBase(R, E, t, 0x23815, 2, 0xc3d2bc, 0xc3d2ac);
    let p = u32(at(R, S - 8, 0x0071d440, 0, 0x130));
    m.w32(E - 0x10, p);
    m.w8(E - 4, 1);
    p = p ? u32(at(R, S - 8, 0x0088adf0, p, 0x22)) : 0;
    m.w8(E - 4, 0);
    vat(R, S - 0x10, L, 0xc, p, 0, 1);
    m.w8(E - 4, 2);
    const q = stageComp(R, S, 0x23, 0xc3d154, [[0x229, 0]]);
    m.w8(E - 4, 0);
    vat(R, S - 0x10, L, 0xc, q, 1, 1);
    return t;
  }));
  // 0088b790: a group with three stages 0x24 (record 0x1f3, which 1), 0x25
  // (0x1f3 with 0, 0x214 with 1), 0x26 (0x214 with 0) at 0, 1, 2
  def(0x0088b790, 0, 'u32', seh(0x0088b790, 0x00a84876, (R, ecx) => {
    const m = R.m, E = R.sp, t = u32(ecx), S = E - 0x24;
    const L = stagedBase(R, E, t, 0x23816, 3, 0xc3d434, 0xc3d420);
    const st = [[0x24, [[0x1f3, 1]]], [0x25, [[0x1f3, 0], [0x214, 1]]], [0x26, [[0x214, 0]]]];
    st.forEach(([id, recs], k) => {
      m.w8(E - 4, 2 * k + 1);
      const p = stageComp(R, S, id, 0xc3cd1c, recs);
      m.w32(E - 0x10, p);
      m.w8(E - 4, 0);
      vat(R, S - 0x10, L, 0xc, p, k, 1);
    });
    return t;
  }));

  // -- drafts of tools/game-oracle/w1j2_xlate.py (straight-line code: the
  // competition constructors and the nations' setup functions; register
  // variables as in the original, checked like the hand ports) -------------
  // The constructors make a competition of one nation's league or cup:
  // 007bb480 (id, type, n), the vftables, the rule bytes +0x6b..+0x6e and
  // +0x68 / +0x69, the season start (+0x89 / +0x8a, and a date local made by
  // 009773e0 whose day goes to +0x94), and 007b4c20 with the class. The
  // setup functions (cdecl: group) add their nation's competitions to the
  // group: a pool slot (0071d440), the constructor, the group's vf +4.
  def(0x008aeb90, 1, null, (R, ecx, a1) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 0xc, 0x0071d440, ecx, 0x11c);
    esi = a1;
    if (!eax) throw new Error('the pool returned 0');
    ecx = eax;
    eax = at(R, E - 8, 0x008ab530, ecx);
    if (!eax) throw new Error('the constructor returned 0');
    edx = m.u32(esi + 0);
    const p7 = eax;
    ecx = esi;
    eax = vat(R, E - 0xc, ecx, 4, p7);   // via edx (the vftable of ecx)
    eax = at(R, E - 0xc, 0x0071d440, ecx, 0x12c);
    if (!eax) throw new Error('the pool returned 0');
    ecx = eax;
    eax = at(R, E - 8, 0x008ac4a0, ecx);
    if (!eax) throw new Error('the constructor returned 0');
    edx = m.u32(esi + 0);
    const p16 = eax;
    ecx = esi;
    eax = vat(R, E - 0xc, ecx, 4, p16);   // via edx (the vftable of ecx)
    eax = at(R, E - 0xc, 0x0071d440, ecx, 0x120);
    if (!eax) throw new Error('the pool returned 0');
    ecx = eax;
    eax = at(R, E - 8, 0x008aa020, ecx);
    if (!eax) throw new Error('the constructor returned 0');
    edx = m.u32(esi + 0);
    const p25 = eax;
    ecx = esi;
    eax = vat(R, E - 0xc, ecx, 4, p25);   // via edx (the vftable of ecx)
    eax = at(R, E - 0xc, 0x0071d440, ecx, 0x140);
    if (!eax) throw new Error('the pool returned 0');
    ecx = eax;
    eax = at(R, E - 8, 0x008acf80, ecx);
    if (!eax) throw new Error('the constructor returned 0');
    edx = m.u32(esi + 0);
    const p34 = eax;
    ecx = esi;
    eax = vat(R, E - 0xc, ecx, 4, p34);   // via edx (the vftable of ecx)
    eax = at(R, E - 0xc, 0x0071d440, ecx, 0x124);
    if (!eax) throw new Error('the pool returned 0');
    ecx = eax;
    eax = at(R, E - 8, 0x008aa970, ecx);
    if (!eax) throw new Error('the constructor returned 0');
    edx = m.u32(esi + 0);
    const p43 = eax;
    ecx = esi;
    eax = vat(R, E - 0xc, ecx, 4, p43);   // via edx (the vftable of ecx)
    eax = at(R, E - 0xc, 0x0071d440, ecx, 0x11c);
    if (!eax) throw new Error('the pool returned 0');
    ecx = eax;
    eax = at(R, E - 8, 0x008aacc0, ecx);
    if (!eax) throw new Error('the constructor returned 0');
    edx = m.u32(esi + 0);
    const p52 = eax;
    ecx = esi;
    eax = vat(R, E - 0xc, ecx, 4, p52);   // via edx (the vftable of ecx)
    eax = at(R, E - 0xc, 0x0071d440, ecx, 0x120);
    if (!eax) throw new Error('the pool returned 0');
    ecx = eax;
    eax = at(R, E - 8, 0x008ab100, ecx);
    if (!eax) throw new Error('the constructor returned 0');
    edx = m.u32(esi + 0);
    const p61 = eax;
    ecx = esi;
    eax = vat(R, E - 0xc, ecx, 4, p61);   // via edx (the vftable of ecx)
    return eax;
  });
  def(0x008ab530, 0, 'u32', (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = 0;   // the SEH chain head (not modelled)
    const p1 = eax;
    esi = ecx;
    m.w32(E - 0x18, esi);
    eax = at(R, E - 0x2c, 0x007bb480, ecx, 0x13db89, 6, 0xffffffff);
    eax = 0;
    const p6 = eax;
    ecx = u32(E - 0x14);
    m.w32(E - 4, eax);
    m.w32(esi + 0, 0xc4092c);
    m.w32(esi + 0xc, 0xc4091c);
    m.w8(esi + 0x89, 4);
    m.w16(esi + 0x8a, 0x7d2);
    m.w8(esi + 0x6b, 5);
    m.w8(esi + 0x6c, (eax & 0xff));
    m.w8(esi + 0x6d, 6);
    m.w8(esi + 0x6e, (eax & 0xff));
    m.w32(E - 0x14, 0xab53bc);
    eax = at(R, E - 0x30, 0x009773e0, ecx, 0x14, 0xb, 0x7d0, p6);
    eax = ((eax & ~0xffff) | (m.u16(E - 0x10) & 0xffff)) >>> 0;
    ecx = esi;
    m.w16(esi + 0x94, (eax & 0xffff));
    m.w8(esi + 0x96, 0xff);
    eax = at(R, E - 0x24, 0x007b4c20, ecx, 2);
    ecx = m.u32(E - 0xc);
    eax = esi;
    return eax;
  });
  def(0x008ac4a0, 0, 'u32', (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = 0;   // the SEH chain head (not modelled)
    const p1 = eax;
    esi = ecx;
    m.w32(E - 0x18, esi);
    eax = at(R, E - 0x30, 0x007bb480, ecx, 0x18708, 7, 0xffffffff);
    ebx = 0;
    m.w32(esi + 0, 0xc40aec);
    m.w32(esi + 0xc, 0xc40adc);
    m.w32(E - 4, ebx);
    m.w32(esi + 0x120, 0xaf2bc0);
    m.w32(esi + 0x124, ebx);
    m.w16(esi + 0x128, (ebx & 0xffff));
    const p12 = ebx;
    eax = 1;
    const p14 = eax;
    ecx = u32(E - 0x14);
    m.w8(E - 4, (eax & 0xff));
    m.w8(esi + 0x89, 4);
    m.w16(esi + 0x8a, 0x7d0);
    m.w8(esi + 0x6b, 3);
    m.w8(esi + 0x6c, (ebx & 0xff));
    m.w8(esi + 0x6d, 0xa);
    m.w8(esi + 0x6e, (eax & 0xff));
    m.w32(E - 0x14, 0xab53bc);
    eax = at(R, E - 0x34, 0x009773e0, ecx, 0xf, p14, 0x7d0, p12);
    eax = ((eax & ~0xffff) | (m.u16(E - 0x10) & 0xffff)) >>> 0;
    ecx = esi;
    m.w16(esi + 0x94, (eax & 0xffff));
    m.w8(esi + 0x96, (ebx & 0xff));
    eax = at(R, E - 0x28, 0x007b4c20, ecx, 3);
    ecx = m.u32(E - 0xc);
    eax = esi;
    return eax;
  });
  def(0x008aa020, 0, 'u32', (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = 0;   // the SEH chain head (not modelled)
    const p1 = eax;
    esi = ecx;
    m.w32(E - 0x18, esi);
    eax = at(R, E - 0x2c, 0x007bb480, ecx, 0x18706, 7, 0xffffffff);
    ecx = u32(E - 0x14);
    m.w32(E - 4, 0);
    m.w32(esi + 0, 0xc4038c);
    m.w32(esi + 0xc, 0xc40378);
    m.w8(esi + 0x89, 4);
    m.w16(esi + 0x8a, 0x7d0);
    m.w8(esi + 0x6b, 4);
    m.w8(esi + 0x6c, 0);
    m.w8(esi + 0x6d, 0xb);
    m.w8(esi + 0x6e, 1);
    m.w32(E - 0x14, 0xab53bc);
    eax = at(R, E - 0x30, 0x009773e0, ecx, 0xf, 2, 0x7d0, 0);
    eax = ((eax & ~0xffff) | (m.u16(E - 0x10) & 0xffff)) >>> 0;
    ecx = esi;
    m.w16(esi + 0x94, (eax & 0xffff));
    m.w8(esi + 0x96, 0);
    eax = at(R, E - 0x24, 0x007b4c20, ecx, 4);
    ecx = m.u32(E - 0xc);
    eax = esi;
    return eax;
  });
  def(0x008acf80, 0, 'u32', (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = 0;   // the SEH chain head (not modelled)
    const p1 = eax;
    esi = ecx;
    m.w32(E - 0x18, esi);
    eax = at(R, E - 0x30, 0x007bb480, ecx, 0x18705, 7, 0xffffffff);
    ebx = 0;
    m.w32(esi + 0, 0xc40c54);
    m.w32(esi + 0xc, 0xc40c44);
    eax = 0xaf7590;
    m.w32(E - 4, ebx);
    m.w32(esi + 0x124, ebx);
    m.w16(esi + 0x128, (ebx & 0xffff));
    m.w32(esi + 0x120, eax);
    m.w16(esi + 0x12c, (ebx & 0xffff));
    m.w32(esi + 0x134, ebx);
    m.w16(esi + 0x138, (ebx & 0xffff));
    m.w32(esi + 0x130, eax);
    m.w16(esi + 0x13c, (ebx & 0xffff));
    const p18 = ebx;
    eax = ((eax & ~0xff) | (1 & 0xff)) >>> 0;
    const p20 = ebx;
    ecx = u32(E - 0x14);
    m.w8(E - 4, 2);
    m.w8(esi + 0x89, 4);
    m.w16(esi + 0x8a, 0x7d0);
    m.w8(esi + 0x6b, (eax & 0xff));
    m.w8(esi + 0x6c, (ebx & 0xff));
    m.w8(esi + 0x6d, 0xa);
    m.w8(esi + 0x6e, (eax & 0xff));
    m.w32(E - 0x14, 0xab53bc);
    eax = at(R, E - 0x34, 0x009773e0, ecx, 0xf, p20, 0x7d0, p18);
    eax = ((eax & ~0xffff) | (m.u16(E - 0x10) & 0xffff)) >>> 0;
    ecx = esi;
    m.w16(esi + 0x94, (eax & 0xffff));
    m.w8(esi + 0x96, (ebx & 0xff));
    eax = at(R, E - 0x28, 0x007b4c20, ecx, 5);
    ecx = m.u32(E - 0xc);
    eax = esi;
    return eax;
  });
  def(0x008aa970, 0, 'u32', (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = 0;   // the SEH chain head (not modelled)
    const p1 = eax;
    esi = ecx;
    m.w32(E - 0x18, esi);
    eax = at(R, E - 0x30, 0x007bb480, ecx, 0x18709, 7, 0xffffffff);
    ebx = 0;
    const p6 = ebx;
    ecx = u32(E - 0x14);
    m.w32(E - 4, ebx);
    m.w32(esi + 0, 0xc404f4);
    m.w32(esi + 0xc, 0xc404e4);
    m.w8(esi + 0x89, 4);
    m.w16(esi + 0x8a, 0x7d0);
    m.w8(esi + 0x6b, 8);
    m.w8(esi + 0x6c, (ebx & 0xff));
    m.w8(esi + 0x6d, 6);
    m.w8(esi + 0x6e, 2);
    m.w32(E - 0x14, 0xab53bc);
    eax = at(R, E - 0x34, 0x009773e0, ecx, 0xf, 2, 0x7d0, p6);
    eax = ((eax & ~0xffff) | (m.u16(E - 0x10) & 0xffff)) >>> 0;
    ecx = esi;
    m.w16(esi + 0x94, (eax & 0xffff));
    m.w8(esi + 0x96, (ebx & 0xff));
    m.w32(esi + 0x120, ebx);
    eax = at(R, E - 0x28, 0x007b4c20, ecx, 3);
    ecx = m.u32(E - 0xc);
    eax = esi;
    return eax;
  });
  def(0x008aacc0, 0, 'u32', (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = 0;   // the SEH chain head (not modelled)
    const p1 = eax;
    esi = ecx;
    m.w32(E - 0x18, esi);
    eax = at(R, E - 0x2c, 0x007bb480, ecx, 0x18704, 7, 0xffffffff);
    ecx = u32(E - 0x14);
    m.w32(E - 4, 0);
    m.w32(esi + 0, 0xc4065c);
    m.w32(esi + 0xc, 0xc4064c);
    m.w8(esi + 0x89, 4);
    m.w16(esi + 0x8a, 0x7d0);
    m.w8(esi + 0x6b, 6);
    m.w8(esi + 0x6c, 0);
    m.w8(esi + 0x6d, 0xb);
    m.w8(esi + 0x6e, 1);
    m.w32(E - 0x14, 0xab53bc);
    eax = at(R, E - 0x30, 0x009773e0, ecx, 0xf, 5, 0x7d0, 0);
    eax = ((eax & ~0xffff) | (m.u16(E - 0x10) & 0xffff)) >>> 0;
    ecx = esi;
    m.w16(esi + 0x94, (eax & 0xffff));
    m.w8(esi + 0x96, 0);
    eax = at(R, E - 0x24, 0x007b4c20, ecx, 3);
    ecx = m.u32(E - 0xc);
    eax = esi;
    return eax;
  });
  def(0x008ab100, 0, 'u32', (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = 0;   // the SEH chain head (not modelled)
    const p1 = eax;
    esi = ecx;
    m.w32(E - 0x18, esi);
    eax = at(R, E - 0x30, 0x007bb480, ecx, 0x18707, 7, 0xffffffff);
    ebx = 0;
    const p6 = ebx;
    ecx = u32(E - 0x14);
    m.w32(E - 4, ebx);
    m.w32(esi + 0, 0xc407c4);
    m.w32(esi + 0xc, 0xc407b4);
    m.w8(esi + 0x89, 4);
    m.w16(esi + 0x8a, 0x7cf);
    m.w8(esi + 0x6b, 7);
    m.w8(esi + 0x6c, (ebx & 0xff));
    m.w8(esi + 0x6d, 9);
    m.w8(esi + 0x6e, 2);
    m.w32(E - 0x14, 0xab53bc);
    eax = at(R, E - 0x34, 0x009773e0, ecx, 0x14, 4, 0x7d0, p6);
    eax = ((eax & ~0xffff) | (m.u16(E - 0x10) & 0xffff)) >>> 0;
    ecx = esi;
    m.w16(esi + 0x94, (eax & 0xffff));
    m.w8(esi + 0x96, (ebx & 0xff));
    eax = at(R, E - 0x28, 0x007b4c20, ecx, 1);
    ecx = m.u32(E - 0xc);
    m.w8(esi + 0x11c, (ebx & 0xff));
    eax = esi;
    return eax;
  });
  def(0x008a1870, 1, null, (R, ecx, a1) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 8, 0x0071d440, ecx, 0x11c);
    if (!eax) throw new Error('the pool returned 0');
    ecx = eax;
    eax = at(R, E - 4, 0x0089d680, ecx);
    esi = a1;
    edx = m.u32(esi + 0);
    const p6 = eax;
    ecx = esi;
    eax = vat(R, E - 0xc, ecx, 4, p6);   // via edx (the vftable of ecx)
    eax = at(R, E - 0xc, 0x0071d440, ecx, 0x120);
    if (!eax) throw new Error('the pool returned 0');
    ecx = eax;
    eax = at(R, E - 8, 0x0089d360, ecx);
    edx = m.u32(esi + 0);
    const p14 = eax;
    ecx = esi;
    eax = vat(R, E - 0xc, ecx, 4, p14);   // via edx (the vftable of ecx)
    eax = at(R, E - 0xc, 0x0071d440, ecx, 0x11c);
    if (!eax) throw new Error('the pool returned 0');
    ecx = eax;
    eax = at(R, E - 8, 0x008a08e0, ecx);
    edx = m.u32(esi + 0);
    const p22 = eax;
    ecx = esi;
    eax = vat(R, E - 0xc, ecx, 4, p22);   // via edx (the vftable of ecx)
    eax = at(R, E - 0xc, 0x0071d440, ecx, 0x11c);
    if (!eax) throw new Error('the pool returned 0');
    ecx = eax;
    eax = at(R, E - 8, 0x008a0dd0, ecx);
    edx = m.u32(esi + 0);
    const p30 = eax;
    ecx = esi;
    eax = vat(R, E - 0xc, ecx, 4, p30);   // via edx (the vftable of ecx)
    eax = at(R, E - 0xc, 0x0071d440, ecx, 0x11c);
    if (!eax) throw new Error('the pool returned 0');
    ecx = eax;
    eax = at(R, E - 8, 0x0089dcb0, ecx);
    edx = m.u32(esi + 0);
    const p38 = eax;
    ecx = esi;
    eax = vat(R, E - 0xc, ecx, 4, p38);   // via edx (the vftable of ecx)
    eax = at(R, E - 0xc, 0x0071d440, ecx, 0x120);
    if (!eax) throw new Error('the pool returned 0');
    ecx = eax;
    eax = at(R, E - 8, 0x0089e220, ecx);
    edx = m.u32(esi + 0);
    const p46 = eax;
    ecx = esi;
    eax = vat(R, E - 0xc, ecx, 4, p46);   // via edx (the vftable of ecx)
    eax = at(R, E - 0xc, 0x0071d440, ecx, 0x11c);
    if (!eax) throw new Error('the pool returned 0');
    ecx = eax;
    eax = at(R, E - 8, 0x008a0580, ecx);
    edx = m.u32(esi + 0);
    const p54 = eax;
    ecx = esi;
    eax = vat(R, E - 0xc, ecx, 4, p54);   // via edx (the vftable of ecx)
    eax = at(R, E - 0xc, 0x0071d440, ecx, 0x11c);
    if (!eax) throw new Error('the pool returned 0');
    ecx = eax;
    eax = at(R, E - 8, 0x008a0220, ecx);
    edx = m.u32(esi + 0);
    const p62 = eax;
    ecx = esi;
    eax = vat(R, E - 0xc, ecx, 4, p62);   // via edx (the vftable of ecx)
    eax = at(R, E - 0xc, 0x0071d440, ecx, 0x11c);
    if (!eax) throw new Error('the pool returned 0');
    ecx = eax;
    eax = at(R, E - 8, 0x008a1600, ecx);
    edx = m.u32(esi + 0);
    const p70 = eax;
    ecx = esi;
    eax = vat(R, E - 0xc, ecx, 4, p70);   // via edx (the vftable of ecx)
    eax = at(R, E - 0xc, 0x0071d440, ecx, 0x11c);
    if (!eax) throw new Error('the pool returned 0');
    ecx = eax;
    eax = at(R, E - 8, 0x008a1280, ecx);
    edx = m.u32(esi + 0);
    const p78 = eax;
    ecx = esi;
    eax = vat(R, E - 0xc, ecx, 4, p78);   // via edx (the vftable of ecx)
    eax = at(R, E - 0xc, 0x0071d440, ecx, 0x11c);
    if (!eax) throw new Error('the pool returned 0');
    ecx = eax;
    eax = at(R, E - 8, 0x008a17c0, ecx);
    edx = m.u32(esi + 0);
    const p86 = eax;
    ecx = esi;
    eax = vat(R, E - 0xc, ecx, 4, p86);   // via edx (the vftable of ecx)
    return eax;
  });
  def(0x0089d680, 0, 'u32', (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = 0;   // the SEH chain head (not modelled)
    const p1 = eax;
    esi = ecx;
    m.w32(E - 0x18, esi);
    eax = at(R, E - 0x2c, 0x007bb480, ecx, 0x13db8e, 0xa, 0xffffffff);
    eax = 0;
    const p6 = eax;
    ecx = u32(E - 0x14);
    m.w32(E - 4, eax);
    m.w32(esi + 0, 0xc3f54c);
    m.w32(esi + 0xc, 0xc3f53c);
    m.w8(esi + 0x89, 2);
    m.w16(esi + 0x8a, 0x7d0);
    m.w8(esi + 0x6b, (eax & 0xff));
    m.w8(esi + 0x6c, (eax & 0xff));
    m.w8(esi + 0x6d, 1);
    m.w8(esi + 0x6e, (eax & 0xff));
    m.w32(E - 0x14, 0xab53bc);
    eax = at(R, E - 0x30, 0x009773e0, ecx, 0xf, 0xa, 0x7d0, p6);
    eax = ((eax & ~0xffff) | (m.u16(E - 0x10) & 0xffff)) >>> 0;
    ecx = esi;
    m.w16(esi + 0x94, (eax & 0xffff));
    m.w8(esi + 0x96, 0xff);
    eax = at(R, E - 0x24, 0x007b4c20, ecx, 2);
    ecx = m.u32(E - 0xc);
    eax = esi;
    return eax;
  });
  def(0x0089d360, 0, 'u32', (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = 0;   // the SEH chain head (not modelled)
    const p1 = eax;
    esi = ecx;
    m.w32(E - 0x18, esi);
    eax = at(R, E - 0x30, 0x007bb480, ecx, 0x23e58, 0xb, 0xffffffff);
    ebx = 0;
    const p6 = ebx;
    ecx = u32(E - 0x14);
    m.w32(E - 4, ebx);
    m.w32(esi + 0, 0xc3f3e4);
    m.w32(esi + 0xc, 0xc3f3d4);
    m.w8(esi + 0x89, 2);
    m.w16(esi + 0x8a, 0x7d2);
    m.w8(esi + 0x6b, 8);
    m.w8(esi + 0x6c, (ebx & 0xff));
    m.w8(esi + 0x6d, 9);
    m.w8(esi + 0x6e, 1);
    m.w32(E - 0x14, 0xab53bc);
    eax = at(R, E - 0x34, 0x009773e0, ecx, 0x1b, 7, 0x7d0, p6);
    eax = ((eax & ~0xffff) | (m.u16(E - 0x10) & 0xffff)) >>> 0;
    ecx = esi;
    m.w16(esi + 0x94, (eax & 0xffff));
    m.w8(esi + 0x96, (ebx & 0xff));
    m.w8(esi + 0x11c, (ebx & 0xff));
    eax = at(R, E - 0x28, 0x007b4c20, ecx, 1);
    ecx = m.u32(E - 0xc);
    eax = esi;
    return eax;
  });
  def(0x008a08e0, 0, 'u32', (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = 0;   // the SEH chain head (not modelled)
    const p1 = eax;
    esi = ecx;
    m.w32(E - 0x18, esi);
    eax = at(R, E - 0x30, 0x007bb480, ecx, 0x1900e, 0xa, 0xffffffff);
    ebx = 0;
    const p6 = ebx;
    ecx = u32(E - 0x14);
    m.w32(E - 4, ebx);
    m.w32(esi + 0, 0xc3fc54);
    m.w32(esi + 0xc, 0xc3fc44);
    m.w8(esi + 0x89, 4);
    m.w16(esi + 0x8a, 0x7d0);
    m.w8(esi + 0x6b, 6);
    m.w8(esi + 0x6c, (ebx & 0xff));
    m.w8(esi + 0x6d, 7);
    m.w8(esi + 0x6e, (ebx & 0xff));
    m.w32(E - 0x14, 0xab53bc);
    eax = at(R, E - 0x34, 0x009773e0, ecx, 0xf, 4, 0x7d0, p6);
    eax = ((eax & ~0xffff) | (m.u16(E - 0x10) & 0xffff)) >>> 0;
    ecx = esi;
    m.w16(esi + 0x94, (eax & 0xffff));
    m.w8(esi + 0x96, (ebx & 0xff));
    eax = at(R, E - 0x28, 0x007b4c20, ecx, 2);
    ecx = m.u32(E - 0xc);
    eax = esi;
    return eax;
  });
  def(0x008a0dd0, 0, 'u32', (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = 0;   // the SEH chain head (not modelled)
    const p1 = eax;
    esi = ecx;
    m.w32(E - 0x18, esi);
    eax = at(R, E - 0x2c, 0x007bb480, ecx, 0x1900c, 0xb, 0xffffffff);
    ecx = 0;
    const p6 = ecx;
    eax = ((eax & ~0xff) | (2 & 0xff)) >>> 0;
    m.w32(E - 4, ecx);
    m.w8(esi + 0x6c, (ecx & 0xff));
    ecx = u32(E - 0x14);
    m.w32(esi + 0, 0xc3fdbc);
    m.w32(esi + 0xc, 0xc3fdac);
    m.w8(esi + 0x89, 4);
    m.w16(esi + 0x8a, 0x7cf);
    m.w8(esi + 0x6b, (eax & 0xff));
    m.w8(esi + 0x6d, (eax & 0xff));
    m.w8(esi + 0x6e, 1);
    m.w32(E - 0x14, 0xab53bc);
    eax = at(R, E - 0x30, 0x009773e0, ecx, 0xc, 0xb, 0x7d0, p6);
    eax = ((eax & ~0xffff) | (m.u16(E - 0x10) & 0xffff)) >>> 0;
    ecx = esi;
    m.w16(esi + 0x94, (eax & 0xffff));
    m.w8(esi + 0x96, 0xff);
    eax = at(R, E - 0x24, 0x007b4c20, ecx, 1);
    ecx = m.u32(E - 0xc);
    eax = esi;
    return eax;
  });
  def(0x0089dcb0, 0, 'u32', (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = 0;   // the SEH chain head (not modelled)
    const p1 = eax;
    esi = ecx;
    m.w32(E - 0x18, esi);
    eax = at(R, E - 0x2c, 0x007bb480, ecx, 0x13db8c, 0xa, 0xffffffff);
    eax = 0;
    const p6 = eax;
    ecx = u32(E - 0x14);
    m.w32(E - 4, eax);
    m.w32(esi + 0, 0xc3f6b4);
    m.w32(esi + 0xc, 0xc3f6a4);
    m.w8(esi + 0x89, 4);
    m.w16(esi + 0x8a, 0x7d0);
    m.w8(esi + 0x6b, 5);
    m.w8(esi + 0x6c, (eax & 0xff));
    m.w8(esi + 0x6d, 6);
    m.w8(esi + 0x6e, (eax & 0xff));
    m.w32(E - 0x14, 0xab53bc);
    eax = at(R, E - 0x30, 0x009773e0, ecx, 0xa, 0xb, 0x7d0, p6);
    eax = ((eax & ~0xffff) | (m.u16(E - 0x10) & 0xffff)) >>> 0;
    ecx = esi;
    m.w16(esi + 0x94, (eax & 0xffff));
    m.w8(esi + 0x96, 0xff);
    eax = at(R, E - 0x24, 0x007b4c20, ecx, 2);
    ecx = m.u32(E - 0xc);
    eax = esi;
    return eax;
  });
  def(0x0089e220, 0, 'u32', (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = 0;   // the SEH chain head (not modelled)
    const p1 = eax;
    esi = ecx;
    m.w32(E - 0x18, esi);
    eax = at(R, E - 0x30, 0x007bb480, ecx, 0x1870d, 0xb, 0xffffffff);
    ebx = 0;
    const p6 = ebx;
    ecx = u32(E - 0x14);
    m.w32(E - 4, ebx);
    m.w32(esi + 0, 0xc3f81c);
    m.w32(esi + 0xc, 0xc3f80c);
    m.w8(esi + 0x89, 4);
    m.w16(esi + 0x8a, 0x7d2);
    m.w8(esi + 0x6b, 8);
    m.w8(esi + 0x6c, (ebx & 0xff));
    m.w8(esi + 0x6d, 6);
    m.w8(esi + 0x6e, 2);
    m.w32(E - 0x14, 0xab53bc);
    eax = at(R, E - 0x34, 0x009773e0, ecx, 0xf, 2, 0x7d0, p6);
    eax = ((eax & ~0xffff) | (m.u16(E - 0x10) & 0xffff)) >>> 0;
    ecx = m.u32(E - 0xc);
    m.w16(esi + 0x94, (eax & 0xffff));
    m.w8(esi + 0x96, (ebx & 0xff));
    m.w8(esi + 0x11c, (ebx & 0xff));
    eax = esi;
    return eax;
  });
  def(0x008a0580, 0, 'u32', (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = 0;   // the SEH chain head (not modelled)
    const p1 = eax;
    esi = ecx;
    m.w32(E - 0x18, esi);
    eax = at(R, E - 0x30, 0x007bb480, ecx, 0x23865, 0xa, 0xffffffff);
    ebx = 0;
    const p6 = ebx;
    ecx = u32(E - 0x14);
    m.w32(E - 4, ebx);
    m.w32(esi + 0, 0xc3faec);
    m.w32(esi + 0xc, 0xc3fadc);
    m.w8(esi + 0x89, 2);
    m.w16(esi + 0x8a, 0x7d3);
    m.w8(esi + 0x6b, 6);
    m.w8(esi + 0x6c, (ebx & 0xff));
    m.w8(esi + 0x6d, 7);
    m.w8(esi + 0x6e, (ebx & 0xff));
    m.w8(esi + 0x68, (ebx & 0xff));
    m.w32(E - 0x14, 0xab53bc);
    eax = at(R, E - 0x34, 0x009773e0, ecx, 0x17, 1, 0x7d0, p6);
    eax = ((eax & ~0xffff) | (m.u16(E - 0x10) & 0xffff)) >>> 0;
    ecx = esi;
    m.w16(esi + 0x94, (eax & 0xffff));
    m.w8(esi + 0x96, (ebx & 0xff));
    eax = at(R, E - 0x28, 0x007b4c20, ecx, 2);
    ecx = m.u32(E - 0xc);
    eax = esi;
    return eax;
  });
  def(0x008a0220, 0, 'u32', (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = 0;   // the SEH chain head (not modelled)
    const p1 = eax;
    esi = ecx;
    m.w32(E - 0x18, esi);
    eax = at(R, E - 0x30, 0x007bb480, ecx, 0x1fbc2, 0xa, 0xffffffff);
    ebx = 0;
    const p6 = ebx;
    ecx = u32(E - 0x14);
    m.w32(E - 4, ebx);
    m.w32(esi + 0, 0xc3f984);
    m.w32(esi + 0xc, 0xc3f974);
    m.w8(esi + 0x89, 2);
    m.w16(esi + 0x8a, 0x7d2);
    m.w8(esi + 0x6b, 0xb);
    m.w8(esi + 0x6c, 0xff);
    m.w8(esi + 0x6d, (ebx & 0xff));
    m.w8(esi + 0x6e, (ebx & 0xff));
    m.w32(E - 0x14, 0xab53bc);
    eax = at(R, E - 0x34, 0x009773e0, ecx, 0xf, 0xb, 0x7d0, p6);
    eax = ((eax & ~0xffff) | (m.u16(E - 0x10) & 0xffff)) >>> 0;
    ecx = esi;
    m.w16(esi + 0x94, (eax & 0xffff));
    m.w8(esi + 0x96, 0xff);
    m.w8(esi + 0x68, (ebx & 0xff));
    eax = at(R, E - 0x28, 0x007b4c20, ecx, 2);
    ecx = m.u32(E - 0xc);
    eax = esi;
    return eax;
  });
  def(0x008a1280, 0, 'u32', (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = 0;   // the SEH chain head (not modelled)
    const p1 = eax;
    esi = ecx;
    m.w32(E - 0x18, esi);
    eax = at(R, E - 0x2c, 0x007bb480, ecx, 0x200ea, 6, 0xffffffff);
    eax = 0;
    const p6 = eax;
    ecx = u32(E - 0x14);
    m.w32(E - 4, eax);
    m.w32(esi + 0, 0xc3ff24);
    m.w32(esi + 0xc, 0xc3ff14);
    m.w8(esi + 0x89, 2);
    m.w16(esi + 0x8a, 0x7d1);
    m.w8(esi + 0x6b, 4);
    m.w8(esi + 0x6c, (eax & 0xff));
    m.w8(esi + 0x6d, 6);
    m.w8(esi + 0x6e, (eax & 0xff));
    m.w8(esi + 0x68, (eax & 0xff));
    m.w32(E - 0x14, 0xab53bc);
    eax = at(R, E - 0x30, 0x009773e0, ecx, 0xc, 9, 0x7d0, p6);
    eax = ((eax & ~0xffff) | (m.u16(E - 0x10) & 0xffff)) >>> 0;
    ecx = esi;
    m.w16(esi + 0x94, (eax & 0xffff));
    m.w8(esi + 0x96, 0xff);
    eax = at(R, E - 0x24, 0x007b4c20, ecx, 2);
    ecx = m.u32(E - 0xc);
    eax = esi;
    return eax;
  });
  def(0x008a1600, 0, 'u32', (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = 0;   // the SEH chain head (not modelled)
    const p1 = eax;
    esi = ecx;
    m.w32(E - 0x18, esi);
    eax = at(R, E - 0x2c, 0x007bb480, ecx, 0x13db8d, 0xa, 0xffffffff);
    eax = 0;
    const p6 = eax;
    ecx = u32(E - 0x14);
    m.w32(E - 4, eax);
    m.w32(esi + 0, 0xc4008c);
    m.w32(esi + 0xc, 0xc4007c);
    m.w8(esi + 0x89, 1);
    m.w16(esi + 0x8a, 0x7d1);
    m.w8(esi + 0x6b, 6);
    m.w8(esi + 0x6c, (eax & 0xff));
    m.w8(esi + 0x6d, 7);
    m.w8(esi + 0x6e, (eax & 0xff));
    m.w8(esi + 0x68, (eax & 0xff));
    m.w32(E - 0x14, 0xab53bc);
    eax = at(R, E - 0x30, 0x009773e0, ecx, 0x11, 0xa, 0x7d0, p6);
    eax = ((eax & ~0xffff) | (m.u16(E - 0x10) & 0xffff)) >>> 0;
    ecx = esi;
    m.w16(esi + 0x94, (eax & 0xffff));
    m.w8(esi + 0x96, 0xff);
    eax = at(R, E - 0x24, 0x007b4c20, ecx, 2);
    ecx = m.u32(E - 0xc);
    eax = esi;
    return eax;
  });
  def(0x008a17c0, 0, 'u32', (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = 0;   // the SEH chain head (not modelled)
    const p1 = eax;
    esi = ecx;
    m.w32(E - 0x18, esi);
    eax = at(R, E - 0x30, 0x007bb480, ecx, 0x13db8b, 6, 0xffffffff);
    ebx = 0;
    const p6 = ebx;
    const p7 = ebx;
    ecx = u32(E - 0x14);
    m.w32(E - 4, ebx);
    m.w32(esi + 0, 0xc401f4);
    m.w32(esi + 0xc, 0xc401e4);
    m.w8(esi + 0x89, 4);
    m.w16(esi + 0x8a, 0x7d0);
    m.w8(esi + 0x6b, 7);
    m.w8(esi + 0x6c, (ebx & 0xff));
    m.w8(esi + 0x6d, 8);
    m.w8(esi + 0x6e, (ebx & 0xff));
    m.w8(esi + 0x68, (ebx & 0xff));
    m.w32(E - 0x14, 0xab53bc);
    eax = at(R, E - 0x34, 0x009773e0, ecx, 0x1e, p7, 0x7d0, p6);
    eax = ((eax & ~0xffff) | (m.u16(E - 0x10) & 0xffff)) >>> 0;
    ecx = esi;
    m.w16(esi + 0x94, (eax & 0xffff));
    m.w8(esi + 0x96, (ebx & 0xff));
    eax = at(R, E - 0x28, 0x007b4c20, ecx, 2);
    ecx = m.u32(E - 0xc);
    eax = esi;
    return eax;
  });
  def(0x0089cd50, 0, 'u32', (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 0x14, 0x007bb480, ecx, 0x13db91, 5, 0xffffffff);
    eax = (eax & ~0xff) >>> 0;
    m.w8(esi + 0x6c, (eax & 0xff));
    m.w8(esi + 0x6e, (eax & 0xff));
    m.w8(esi + 0x69, (eax & 0xff));
    m.w32(esi + 0, 0xc3f27c);
    m.w32(esi + 0xc, 0xc3f26c);
    m.w8(esi + 0x6b, 7);
    m.w8(esi + 0x6d, 0xb);
    m.w8(esi + 0x68, 0xff);
    eax = esi;
    return eax;
  });
  def(0x007ff200, 1, null, (R, ecx, a1) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 0xc, 0x0071d440, ecx, 0x11c);
    esi = a1;
    if (!eax) throw new Error('the pool returned 0');
    ecx = eax;
    eax = at(R, E - 8, 0x007fe790, ecx);
    if (!eax) throw new Error('the constructor returned 0');
    edx = m.u32(esi + 0);
    const p7 = eax;
    ecx = esi;
    eax = vat(R, E - 0xc, ecx, 4, p7);   // via edx (the vftable of ecx)
    eax = at(R, E - 0xc, 0x0071d440, ecx, 0x11c);
    if (!eax) throw new Error('the pool returned 0');
    ecx = eax;
    eax = at(R, E - 8, 0x007fedd0, ecx);
    if (!eax) throw new Error('the constructor returned 0');
    edx = m.u32(esi + 0);
    const p16 = eax;
    ecx = esi;
    eax = vat(R, E - 0xc, ecx, 4, p16);   // via edx (the vftable of ecx)
    eax = at(R, E - 0xc, 0x0071d440, ecx, 0x11c);
    if (!eax) throw new Error('the pool returned 0');
    ecx = eax;
    eax = at(R, E - 8, 0x007feca0, ecx);
    if (!eax) throw new Error('the constructor returned 0');
    edx = m.u32(esi + 0);
    const p25 = eax;
    ecx = esi;
    eax = vat(R, E - 0xc, ecx, 4, p25);   // via edx (the vftable of ecx)
    eax = at(R, E - 0xc, 0x0071d440, ecx, 0x11c);
    if (!eax) throw new Error('the pool returned 0');
    ecx = eax;
    eax = at(R, E - 8, 0x007fed50, ecx);
    if (!eax) throw new Error('the constructor returned 0');
    edx = m.u32(esi + 0);
    const p34 = eax;
    ecx = esi;
    eax = vat(R, E - 0xc, ecx, 4, p34);   // via edx (the vftable of ecx)
    return eax;
  });
  def(0x007fe790, 0, 'u32', (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = 0;   // the SEH chain head (not modelled)
    const p1 = eax;
    const p2 = ecx;
    esi = ecx;
    m.w32(E - 0x10, esi);
    eax = at(R, E - 0x24, 0x007bb480, ecx, 0x13db92, 4, 0xffffffff);
    eax = 0;
    ecx = esi;
    m.w32(E - 4, eax);
    m.w32(esi + 0, 0xc27f04);
    m.w32(esi + 0xc, 0xc27ef0);
    m.w8(esi + 0x6b, 6);
    m.w8(esi + 0x6c, (eax & 0xff));
    m.w8(esi + 0x6d, 5);
    m.w8(esi + 0x6e, 1);
    m.w16(esi + 0x94, 0xfffe);
    m.w8(esi + 0x96, (eax & 0xff));
    m.w8(esi + 0x69, (eax & 0xff));
    m.w8(esi + 0x68, (eax & 0xff));
    eax = at(R, E - 0x1c, 0x007b4c20, ecx, 3);
    ecx = m.u32(E - 0xc);
    m.w8(esi + 0x6a, 2);
    eax = esi;
    return eax;
  });
  def(0x007fedd0, 0, 'u32', (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = 0;   // the SEH chain head (not modelled)
    const p1 = eax;
    const p2 = ecx;
    esi = ecx;
    m.w32(E - 0x10, esi);
    eax = at(R, E - 0x24, 0x007bb480, ecx, 0x13db94, 4, 0xffffffff);
    ecx = 1;
    eax = 0;
    m.w8(esi + 0x6e, (ecx & 0xff));
    m.w8(esi + 0x69, (ecx & 0xff));
    const p10 = ecx;
    ecx = esi;
    m.w32(E - 4, eax);
    m.w32(esi + 0, 0xc2833c);
    m.w32(esi + 0xc, 0xc2832c);
    m.w8(esi + 0x6b, 6);
    m.w8(esi + 0x6c, (eax & 0xff));
    m.w8(esi + 0x6d, 4);
    m.w16(esi + 0x94, 0xfffe);
    m.w8(esi + 0x96, (eax & 0xff));
    m.w8(esi + 0x68, (eax & 0xff));
    eax = at(R, E - 0x1c, 0x007b4c20, ecx, p10);
    ecx = m.u32(E - 0xc);
    m.w8(esi + 0x6a, 2);
    eax = esi;
    return eax;
  });
  def(0x007feca0, 0, 'u32', (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = 0;   // the SEH chain head (not modelled)
    const p1 = eax;
    const p2 = ecx;
    esi = ecx;
    m.w32(E - 0x10, esi);
    eax = at(R, E - 0x24, 0x007bb480, ecx, 0x13db96, 4, 0xffffffff);
    eax = 0;
    ecx = esi;
    m.w32(E - 4, eax);
    m.w32(esi + 0, 0xc2806c);
    m.w32(esi + 0xc, 0xc2805c);
    m.w8(esi + 0x6b, 5);
    m.w8(esi + 0x6c, (eax & 0xff));
    m.w8(esi + 0x6d, 7);
    m.w8(esi + 0x6e, (eax & 0xff));
    m.w16(esi + 0x94, 0xfffe);
    m.w8(esi + 0x96, (eax & 0xff));
    m.w8(esi + 0x69, (eax & 0xff));
    m.w8(esi + 0x68, (eax & 0xff));
    eax = at(R, E - 0x1c, 0x007b4c20, ecx, 1);
    ecx = m.u32(E - 0xc);
    eax = esi;
    return eax;
  });
  def(0x007fed50, 0, 'u32', (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 0x14, 0x007bb480, ecx, 0x13db95, 5, 0xffffffff);
    eax = (eax & ~0xff) >>> 0;
    m.w8(esi + 0x6c, (eax & 0xff));
    m.w8(esi + 0x6e, (eax & 0xff));
    m.w32(esi + 0, 0xc281d4);
    m.w32(esi + 0xc, 0xc281c4);
    m.w8(esi + 0x6b, 7);
    m.w8(esi + 0x6d, 8);
    eax = esi;
    return eax;
  });
  def(0x0088a0b0, 0, 'u32', (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = 0;   // the SEH chain head (not modelled)
    const p1 = eax;
    const p2 = ecx;
    esi = ecx;
    m.w32(E - 0x10, esi);
    eax = at(R, E - 0x24, 0x007bb480, ecx, 0x20, 0, 0);
    eax = 1;
    const p7 = eax;
    ecx = esi;
    m.w32(E - 4, 0);
    m.w32(esi + 0, 0xc3ca4c);
    m.w32(esi + 0xc, 0xc3ca3c);
    m.w8(esi + 0x6b, 7);
    m.w8(esi + 0x6c, 0);
    m.w8(esi + 0x6d, 5);
    m.w8(esi + 0x6e, (eax & 0xff));
    m.w8(esi + 0x68, 0);
    m.w8(esi + 0x69, (eax & 0xff));
    eax = at(R, E - 0x1c, 0x007b4c20, ecx, p7);
    ecx = m.u32(E - 0xc);
    eax = esi;
    return eax;
  });
  def(0x0088a390, 0, 'u32', (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = 0;   // the SEH chain head (not modelled)
    const p1 = eax;
    const p2 = ecx;
    esi = ecx;
    m.w32(E - 0x10, esi);
    eax = at(R, E - 0x24, 0x007bb480, ecx, 0x21, 1, 1);
    eax = 0;
    ecx = esi;
    m.w32(E - 4, eax);
    m.w32(esi + 0, 0xc3cbb4);
    m.w32(esi + 0xc, 0xc3cba4);
    m.w8(esi + 0x6b, 7);
    m.w8(esi + 0x6c, (eax & 0xff));
    m.w8(esi + 0x6d, 5);
    m.w8(esi + 0x6e, 1);
    m.w8(esi + 0x68, (eax & 0xff));
    m.w8(esi + 0x69, 2);
    eax = at(R, E - 0x1c, 0x007b4c20, ecx, 1);
    ecx = m.u32(E - 0xc);
    eax = esi;
    return eax;
  });
  def(0x0088be20, 0, 'u32', (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = 0;   // the SEH chain head (not modelled)
    const p1 = eax;
    ebx = 0;
    const p3 = ebx;
    esi = ecx;
    m.w32(E - 0x18, esi);
    eax = at(R, E - 0x30, 0x007bb480, ecx, 0x13dba4, 2, p3);
    m.w32(esi + 0, 0xc3d5ac);
    m.w32(esi + 0xc, 0xc3d598);
    eax = 0xaf7590;
    m.w32(E - 4, ebx);
    m.w32(esi + 0x120, ebx);
    m.w16(esi + 0x124, (ebx & 0xffff));
    m.w32(esi + 0x11c, eax);
    m.w16(esi + 0x128, (ebx & 0xffff));
    m.w32(esi + 0x130, ebx);
    m.w16(esi + 0x134, (ebx & 0xffff));
    m.w32(esi + 0x12c, eax);
    m.w16(esi + 0x138, (ebx & 0xffff));
    const p19 = ebx;
    eax = ((eax & ~0xff) | (1 & 0xff)) >>> 0;
    ecx = u32(E - 0x14);
    m.w8(E - 4, 2);
    m.w8(esi + 0x6b, 7);
    m.w8(esi + 0x6c, (ebx & 0xff));
    m.w8(esi + 0x6d, 5);
    m.w8(esi + 0x6e, (eax & 0xff));
    m.w8(esi + 0x69, (ebx & 0xff));
    m.w8(esi + 0x68, (eax & 0xff));
    m.w32(E - 0x14, 0xab53bc);
    eax = at(R, E - 0x34, 0x009773e0, ecx, 0x18, 6, 0x7d0, p19);
    eax = ((eax & ~0xffff) | (m.u16(E - 0x10) & 0xffff)) >>> 0;
    ecx = m.u32(E - 0xc);
    m.w16(esi + 0x94, (eax & 0xffff));
    m.w8(esi + 0x96, (ebx & 0xff));
    eax = esi;
    return eax;
  });
  def(0x0088a620, 0, 'u32', (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 0x14, 0x007bb480, ecx, 0x13dba6, 5, 0xffffffff);
    eax = (eax & ~0xff) >>> 0;
    m.w8(esi + 0x6c, (eax & 0xff));
    m.w8(esi + 0x6e, (eax & 0xff));
    m.w8(esi + 0x68, (eax & 0xff));
    m.w32(esi + 0, 0xc3cfec);
    m.w32(esi + 0xc, 0xc3cfdc);
    m.w8(esi + 0x6b, 7);
    m.w8(esi + 0x6d, 8);
    eax = esi;
    return eax;
  });
  def(0x008bbac0, 2, 'u32', (R, ecx, a1, a2) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = a2;
    esi = ecx;
    ecx = a1;
    const p3 = eax;
    const p4 = ecx;
    ecx = esi;
    eax = at(R, E - 0x14, 0x007bb480, ecx, p4, p3, 0);
    eax = 0x49742400;
    m.w32(esi + 0x12c, eax);
    m.w32(esi + 0x128, eax);
    m.w32(esi + 0x124, eax);
    m.w32(esi + 0x120, eax);
    m.w32(esi + 0, 0xc41944);
    m.w32(esi + 0xc, 0xc41934);
    m.w32(esi + 0x11c, 0);
    eax = esi;
    return eax;
  });
  def(0x0072bbd0, 1, 'u32', (R, ecx, a1) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = 0;   // the SEH chain head (not modelled)
    const p1 = eax;
    const p2 = ecx;
    eax = a1;
    esi = ecx;
    m.w32(E - 0x10, esi);
    m.w32(esi + 4, eax);
    m.w32(esi + 0xc, 0xab53ac);
    edi = 0;
    m.w32(esi + 0, 0xab5e0c);
    m.w32(esi + 0xc, 0xab5df8);
    ecx = (esi + 0x18) >>> 0;
    m.w32(E - 4, edi);
    m.w32(esi + 0x14, 0xffffffff);
    eax = at(R, E - 0x1c, 0x0097ac30, ecx);
    ecx = (esi + 0x28) >>> 0;
    m.w8(E - 4, 1);
    eax = at(R, E - 0x1c, 0x0097ac30, ecx);
    ecx = (esi + 0x38) >>> 0;
    m.w8(E - 4, 2);
    eax = at(R, E - 0x1c, 0x0097ac30, ecx);
    m.w32(esi + 0x54, edi);
    m.w32(esi + 0x58, edi);
    ecx = esi;
    m.w8(E - 4, 3);
    m.w32(esi + 0x5c, edi);
    eax = at(R, E - 0x1c, 0x0072aa40, ecx);
    ecx = m.u32(E - 0xc);
    eax = esi;
    return eax;
  });

  const api = { PORTS: P, SPEC, def, releasePages, seh };
  if (node && module.exports) module.exports = api;
  else root.CMGameRulesGroups = api;
})(this);
