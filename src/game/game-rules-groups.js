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
  def(0x00401860, 0, 'u8', (R) => ((R.regs && R.regs.eax != null ? R.regs.eax >>> 0 : 0) & ~0xff) >>> 0);
  // 007ed390: a virtual method answering 1 (al)
  def(0x007ed390, 0, 'u8', (R) => (((R.regs && R.regs.eax != null ? R.regs.eax >>> 0 : 0) & ~0xff) | 1) >>> 0);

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
    m.w32(u32(m.u32(a + 4) + 4 * i8(b)), p);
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
    // W1-Z4: from here bl is the stage counter: when the register shadow
    // knows ebx (007b0730's), its low byte follows bl (docs/game-heap.md 48)
    const rb = R.regs ? R.regs.ebx : undefined;
    let ebx = rb === undefined || rb === null ? null : u32(rb);
    const withBx = f => (ebx === null ? f() : B.withRegs(R, { ebx }, f));
    if (i8(m.u8(g + 8)) > 0) {
      do {
        const c = u32(withBx(() => vat(R, E - 0x38, g, 0x24, m.u32(E - 0x20))));
        if (u32(sink) !== 0) withBx(() => vat(R, E - 0x38, sink, 4, c));
        m.w32(c + 0x80, g);
        if (u32(withBx(() => vat(R, E - 0x34, c, 0x20))) & 0xff) {
          let bl = 0;
          if (ebx !== null) ebx = u32((ebx & ~0xff) | bl);
          m.w8(E - 0x1c, bl);
          if (i8(m.u8(c + 0x124)) > 0) {
            do {
              if (ebx !== null) ebx = u32((ebx & ~0xff) | bl);
              const s = u32(withBx(() => vat(R, E - 0x38, c + 0x11c, 0x24, m.u32(E - 0x1c))));
              if (u32(sink) !== 0) withBx(() => vat(R, E - 0x38, sink, 4, s));
              m.w32(s + 0x80, g);
              m.w32(s + 0x11c, c);
              m.w8(s + 0x98, m.u8(c + 0x98));
              bl = (bl + 1) & 0xff;
              m.w8(E - 0x1c, bl);
            } while (i8(bl) < i8(m.u8(c + 0x124)));
            if (ebx !== null) ebx = u32((ebx & ~0xff) | bl);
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
    if (i8(level & 0xff) < 2) return;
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

  // W1-Z1 (reached on one other save only, by the 5th group setup): a
  // nation's setup 00891240 (cdecl: group, level byte), by hand: the
  // 009824d0 call on the u8 at 00d0d30c (its answer unused), then eight
  // competitions (pool slot 0071d440, constructor, the group's vf +4; a
  // null slot adds 0); 00890cf0 when the level (i8) is above 1 from
  // version 5 (u16 at 00d24740), above 3 before; 00890ee0 when it is above
  // 3. Its constructors below are drafts of w1j2_xlate.py.
  def(0x00891240, 2, null, (R, _c, g, level) => {
    const m = R.m, E = R.sp;
    g = u32(g);
    at(R, E - 8, 0x009824d0, 0, m.u8(0x00d0d30c));
    // the first slot is made before ebx and esi are pushed: the pool
    // entered at E - 0xc (009824d0's argument still pushed), the
    // constructor at E - 4; the others at S - 8 and S - 4
    const S = E - 8;
    const add = (spPool, spCtor, size, ctor) => {
      const p = u32(at(R, spPool, 0x0071d440, 0, size));
      return p ? u32(at(R, spCtor, ctor, p)) : 0;
    };
    let c = add(E - 0xc, E - 4, 0x11c, 0x00890f20);
    vat(R, S - 8, g, 4, c);
    for (const [size, ctor] of [[0x11c, 0x00890aa0], [0x11c, 0x00890f90], [0x11c, 0x00891070], [0x11c, 0x008908c0],
      [0x11c, 0x00890920], [0x120, 0x00890b30], [0x11c, 0x00890880]]) {
      c = add(S - 8, S - 4, size, ctor);
      vat(R, S - 8, g, 4, c);
    }
    const bl = i8(level & 0xff);
    if (m.u16(0x00d24740) >= 5 ? bl > 1 : bl > 3) vat(R, S - 8, g, 4, add(S - 8, S - 4, 0x11c, 0x00890cf0));
    if (bl > 3) vat(R, S - 8, g, 4, add(S - 8, S - 4, 0x11c, 0x00890ee0));
  });
  def(0x00890f20, 0, 'u32', (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 0x14, 0x007bb480, ecx, 0xb, 0, 0);
    m.w32(esi + 0, 0xc3e264);
    m.w32(esi + 0xc, 0xc3e254);
    m.w8(esi + 0x6b, 7);
    m.w8(esi + 0x6c, 0);
    m.w8(esi + 0x6d, 4);
    m.w8(esi + 0x6e, 1);
    m.w8(esi + 0x69, 0);
    eax = esi;
    return eax;
  });
  def(0x00890aa0, 0, 'u32', (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 0x14, 0x007bb480, ecx, 0xc, 1, 1);
    eax = (eax & ~0xff) >>> 0;
    m.w8(esi + 0x6c, (eax & 0xff));
    m.w8(esi + 0x69, (eax & 0xff));
    m.w32(esi + 0, 0xc3dcc4);
    m.w32(esi + 0xc, 0xc3dcb4);
    m.w8(esi + 0x6b, 7);
    m.w8(esi + 0x6d, 5);
    m.w8(esi + 0x6e, 1);
    eax = esi;
    return eax;
  });
  def(0x00890f90, 0, 'u32', (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 0x14, 0x007bb480, ecx, 0xd, 1, 2);
    eax = (eax & ~0xff) >>> 0;
    m.w8(esi + 0x6c, (eax & 0xff));
    m.w8(esi + 0x69, (eax & 0xff));
    m.w32(esi + 0, 0xc3e3cc);
    m.w32(esi + 0xc, 0xc3e3bc);
    m.w8(esi + 0x6b, 7);
    m.w8(esi + 0x6d, 5);
    m.w8(esi + 0x6e, 1);
    eax = esi;
    return eax;
  });
  def(0x00891070, 0, 'u32', (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 0x14, 0x007bb480, ecx, 0xe, 1, 3);
    eax = (eax & ~0xff) >>> 0;
    m.w8(esi + 0x6c, (eax & 0xff));
    m.w8(esi + 0x69, (eax & 0xff));
    m.w32(esi + 0, 0xc3e534);
    m.w32(esi + 0xc, 0xc3e524);
    m.w8(esi + 0x6b, 7);
    m.w8(esi + 0x6d, 5);
    m.w8(esi + 0x6e, 1);
    eax = esi;
    return eax;
  });
  def(0x008908c0, 0, 'u32', (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 0x14, 0x007bb480, ecx, 0x1aa91, 1, 4);
    eax = (eax & ~0xff) >>> 0;
    m.w8(esi + 0x6c, (eax & 0xff));
    m.w8(esi + 0x69, (eax & 0xff));
    m.w32(esi + 0, 0xc3d9f4);
    m.w32(esi + 0xc, 0xc3d9e4);
    m.w8(esi + 0x6b, 7);
    m.w8(esi + 0x6d, 5);
    m.w8(esi + 0x6e, 1);
    eax = esi;
    return eax;
  });
  def(0x00890920, 0, 'u32', (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 0x14, 0x007bb480, ecx, 0x13dbb2, 2, 0xffffffff);
    m.w32(esi + 0, 0xc3db5c);
    m.w32(esi + 0xc, 0xc3db4c);
    m.w8(esi + 0x6b, 9);
    m.w8(esi + 0x6c, 0);
    m.w8(esi + 0x6d, 4);
    m.w8(esi + 0x6e, 1);
    eax = esi;
    return eax;
  });
  def(0x00890b30, 0, 'u32', (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = 0;   // the SEH chain head (not modelled)
    const p1 = eax;
    esi = ecx;
    m.w32(E - 0x18, esi);
    eax = at(R, E - 0x30, 0x007bb480, ecx, 0x13dbb3, 3, 0xffffffff);
    ebx = 0;
    const p6 = ebx;
    ecx = u32(E - 0x14);
    m.w32(E - 4, ebx);
    m.w32(esi + 0, 0xc3de2c);
    m.w32(esi + 0xc, 0xc3de1c);
    m.w8(esi + 0x6b, 7);
    m.w8(esi + 0x6c, (ebx & 0xff));
    m.w8(esi + 0x6d, 2);
    m.w8(esi + 0x6e, 1);
    m.w8(esi + 0x11c, (ebx & 0xff));
    m.w32(E - 0x14, 0xab53bc);
    eax = at(R, E - 0x34, 0x009773e0, ecx, 1, 6, 0x7d0, p6);
    eax = ((eax & ~0xffff) | (m.u16(E - 0x10) & 0xffff)) >>> 0;
    ecx = m.u32(E - 0xc);
    m.w16(esi + 0x94, (eax & 0xffff));
    m.w8(esi + 0x96, (ebx & 0xff));
    eax = esi;
    return eax;
  });
  def(0x00890880, 0, 'u32', (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 0x14, 0x007bb480, ecx, 0x13dbb4, 5, 0xffffffff);
    eax = (eax & ~0xff) >>> 0;
    ecx = ((ecx & ~0xff) | (7 & 0xff)) >>> 0;
    m.w8(esi + 0x6c, (eax & 0xff));
    m.w8(esi + 0x6e, (eax & 0xff));
    m.w32(esi + 0, 0xc3d88c);
    m.w32(esi + 0xc, 0xc3d87c);
    m.w8(esi + 0x6b, (ecx & 0xff));
    m.w8(esi + 0x6d, (ecx & 0xff));
    eax = esi;
    return eax;
  });
  def(0x00890cf0, 0, 'u32', (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = 0;   // the SEH chain head (not modelled)
    const p1 = eax;
    const p2 = ecx;
    esi = ecx;
    m.w32(E - 0x10, esi);
    eax = at(R, E - 0x24, 0x007bb480, ecx, 0x13dbb5, 4, 0xffffffff);
    eax = 0;
    ecx = esi;
    m.w32(E - 4, eax);
    m.w32(esi + 0, 0xc3df94);
    m.w32(esi + 0xc, 0xc3df84);
    m.w8(esi + 0x6b, 9);
    m.w8(esi + 0x6c, (eax & 0xff));
    m.w8(esi + 0x6d, 3);
    m.w8(esi + 0x6e, 1);
    eax = at(R, E - 0x1c, 0x007b4c20, ecx, 3);
    ecx = m.u32(E - 0xc);
    eax = esi;
    return eax;
  });
  def(0x00890ee0, 0, 'u32', (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 0x14, 0x007bb480, ecx, 0x1aa92, 4, 0xffffffff);
    eax = ((eax & ~0xff) | (1 & 0xff)) >>> 0;
    m.w8(esi + 0x6c, (eax & 0xff));
    m.w8(esi + 0x6e, (eax & 0xff));
    m.w32(esi + 0, 0xc3e0fc);
    m.w32(esi + 0xc, 0xc3e0ec);
    m.w8(esi + 0x6b, 0);
    m.w8(esi + 0x6d, 4);
    eax = esi;
    return eax;
  });

  // ===================================================================================
  // W1-J2b: the competition manager's constructor 007d5000 and its callees
  // ===================================================================================
  const f32buf = new DataView(new ArrayBuffer(4));
  const f32 = (m, a) => { f32buf.setUint32(0, m.u32(a), true); return f32buf.getFloat32(0, true); };
  const FREE = (R, p) => R.free(u32(p));          // call [00ab51dc] (cdecl free)
  const WR8 = 0x00974400, WR16 = 0x00974410, WR32 = 0x00974440;

  // -- small constructors (plain field stores) -----------------------------------------
  // 007ceca0 / 004df1b0 / 008c1bb0 / 008c2740: vector-element constructors
  // (reached only through 00a400ac): zeroed words, a vftable
  def(0x007ceca0, 0, 'u32', (R, t) => { const m = R.m; m.w32(t + 4, 0); m.w32(t + 8, 0); m.w32(t + 0xc, 0); m.w8(t, 0); return u32(t); });
  def(0x004df1b0, 0, 'u32', (R, t) => { const m = R.m; m.w32(t + 4, 0); m.w32(t + 8, 0); m.w32(t, 0xaf49a8); m.w32(t + 0xc, 0); return u32(t); });
  def(0x008c1bb0, 0, 'u32', (R, t) => { R.m.w32(t, 0xbf5168); return u32(t); });
  def(0x008c2740, 0, 'u32', (R, t) => { R.m.w32(t, 0xbf5178); return u32(t); });
  // 007f0580: two empty lists (vftables c2630c / c2633c), word +0x20
  def(0x007f0580, 0, 'u32', (R, t) => {
    const m = R.m;
    m.w32(t + 4, 0); m.w16(t + 8, 0); m.w16(t + 0xc, 0); m.w32(t, 0xc2630c);
    m.w32(t + 0x14, 0); m.w16(t + 0x18, 0); m.w16(t + 0x1c, 0); m.w32(t + 0x10, 0xc2633c);
    m.w16(t + 0x20, 0);
    return u32(t);
  });
  // 007f62e0: lists and a date (vftables c277c0 / c277f0 / c27640 / c27820 /
  // c27850; date vftable ab53bc, year 0x76c)
  def(0x007f62e0, 0, 'u32', (R, t) => {
    const m = R.m;
    m.w32(t + 4, 0xc277c0); m.w32(t + 8, 0); m.w16(t + 0xc, 0); m.w16(t + 0x10, 0);
    m.w32(t + 0x18, 0); m.w32(t + 0x1c, 0); m.w32(t + 0x20, 0); m.w32(t + 0x14, 0xc277f0);
    m.w32(t + 0x2c, 0); m.w32(t + 0x30, 0); m.w32(t + 0x28, 0xc27640); m.w32(t + 0x34, 0);
    m.w32(t + 0x3c, 0); m.w16(t + 0x40, 0); m.w16(t + 0x44, 0); m.w32(t + 0x38, 0xc27820);
    m.w32(t + 0x48, 0xab53bc); m.w16(t + 0x4e, 0x76c); m.w16(t + 0x4c, 0);
    m.w32(t + 0x54, 0); m.w16(t + 0x58, 0); m.w16(t + 0x5c, 0); m.w32(t + 0x50, 0xc27850);
    m.w32(t, 0); m.w8(t + 0x60, 0);
    return u32(t);
  });
  // 007fd4e0: global reset: word 00d556e8 = 0, the buffer 00d5570c freed and
  // cleared, bytes 00d55710 / 00d55714 = 0
  def(0x007fd4e0, 0, null, (R) => {
    const m = R.m;
    m.w16(0x00d556e8, 0);
    const p = m.u32(0x00d5570c);
    if (p !== 0) { FREE(R, p); m.w32(0x00d5570c, 0); }
    m.w8(0x00d55710, 0); m.w8(0x00d55714, 0);
  });
  // 007d7600: W1-J3's port (game-rules-comps.js, a +J2 row there), registered by
  // src/test/game-dbj2-link.js
  // 0097cf50 (src string): the cached narrow copy (+8) freed, then the text
  // of src (+4) assigned (0097cc10); returns this
  def(0x0097cf50, 1, 'u32', (R, ecx, src) => {
    const m = R.m, E = R.sp, t = u32(ecx);
    const p = m.u32(t + 8);
    if (p !== 0) { FREE(R, p); m.w32(t + 8, 0); }
    at(R, E - 0xc, 0x0097cc10, t, u32(u32(src) + 4));
    return t;
  });

  // -- the record-size measure (a blank competition record written to a temp file) ------
  // 006a9e10: a date pair with a list (vftables ab53bc / af2e54 / ae0f88 / ae0f78)
  function datesCtor(m, t) {
    m.w32(t, 0xab53bc); m.w16(t + 4, 0); m.w16(t + 6, 0x76c);
    m.w32(t + 0xc, 0xaf2e54); m.w16(t + 0x16, 0x76c); m.w32(t + 0x10, 0xab53bc); m.w16(t + 0x14, 0);
    m.w32(t + 0x20, 0xab534c); m.w32(t + 0x1c, 0xae0f88); m.w32(t + 0x20, 0xae0f78);
    m.w32(t + 0x24, 0xffffffff); m.w32(t + 0x28, 0); m.w32(t + 0x2c, 0); m.w32(t + 0x30, 0);
    m.w32(t + 0x3c, 0); m.w32(t + 0x38, 0); m.w32(t + 0x18, 0xffffffff);
    return u32(t);
  }
  def(0x006a9e10, 0, 'u32', (R, t) => datesCtor(R.m, t));
  // 006e5b70: the blank record's sub-objects (four list groups at +0x3c,
  // +0x7c, +0xc4, +0x100, three date pairs at +0x13c / +0x154 / +0x16c /
  // +0x184, a list group at +0x1b4, then 006a9e10 at +0x234 and +0x27c)
  def(0x006e5b70, 0, 'u32', (R, ecx) => {
    const m = R.m, E = R.sp, t = u32(ecx);
    const grp = (o, last) => {      // last: the -1 word's offset from o
      m.w32(t + o, 0xaf2e54); m.w32(t + o + 4, 0xab53bc); m.w16(t + o + 0xa, 0x76c); m.w16(t + o + 8, 0);
      m.w32(t + o + 0x14, 0xab534c); m.w32(t + o + 0x10, 0xae0f88); m.w32(t + o + 0x14, 0xae0f78);
      m.w32(t + o + 0x18, 0xffffffff); m.w32(t + o + 0x1c, 0); m.w32(t + o + 0x20, 0); m.w32(t + o + 0x24, 0);
      m.w32(t + o + 0x30, 0); m.w32(t + o + 0x2c, 0); m.w32(t + o + last, 0xffffffff);
    };
    // +0x3c: the -1 word +0x48 is written after +0x68 / +0x6c (same values)
    grp(0x3c, 0xc); grp(0x7c, 0xc); grp(0xc4, 0xc); grp(0x100, 0xc);
    for (const o of [0x13c, 0x154, 0x16c, 0x184]) {
      m.w32(t + o + 4, 0xab53bc); m.w16(t + o + 0xa, 0x76c); m.w16(t + o + 8, 0);
      m.w32(t + o + 0xc, 0xab53bc); m.w16(t + o + 0x12, 0x76c); m.w16(t + o + 0x10, 0);
      m.w32(t + o, 0xffffffff);
    }
    grp(0x1b4, 0xc);
    at(R, E - 0x14, 0x006a9e10, t + 0x234);
    at(R, E - 0x14, 0x006a9e10, t + 0x27c);
    return t;
  });
  // 006e5e10: the blank record's destructor: the list and date vftables of
  // the sub-objects reset to their bases (ab534c / ab53bc)
  def(0x006e5e10, 0, null, (R, ecx) => {
    const m = R.m, t = u32(ecx);
    const A = 0xab534c, D = 0xab53bc;
    m.w32(t + 0x29c, A);
    m.w32(t + 0x28c, D); m.w32(t + 0x288, A); m.w32(t + 0x27c, D);
    m.w32(t + 0x254, A);
    m.w32(t + 0x244, D); m.w32(t + 0x240, A); m.w32(t + 0x234, D);
    m.w32(t + 0x1c8, A);
    m.w32(t + 0x1b8, D); m.w32(t + 0x1b4, A);
    for (const o of [0x190, 0x188, 0x178, 0x170, 0x160, 0x158, 0x148, 0x140]) m.w32(t + o, D);
    m.w32(t + 0x114, A);
    m.w32(t + 0x104, D); m.w32(t + 0x100, A);
    m.w32(t + 0xd8, A);
    m.w32(t + 0xc8, D); m.w32(t + 0xc4, A);
    m.w32(t + 0x90, A);
    m.w32(t + 0x80, D); m.w32(t + 0x7c, A);
    m.w32(t + 0x50, A);
    m.w32(t + 0x3c, A); m.w32(t + 0x40, D);
  });
  // 007bc510: every id of the blank record -1 (and the float +0x200 -1.0)
  def(0x007bc510, 0, null, (R, ecx) => {
    const m = R.m, t = u32(ecx), F = 0xffffffff;
    m.w32(t + 4, F); m.w8(t, 0xff); m.w32(t + 0xc, F); m.w16(t + 8, 0xffff);
    m.w32(t + 0x18, F); m.w16(t + 0x14, 0xffff); m.w32(t + 0x24, F); m.w16(t + 0x20, 0xffff);
    m.w32(t + 0x30, F); m.w8(t + 0x2d, 0xff); m.w8(t + 0x2c, 0xff);
    for (const o of [0x38, 0x78, 0xbc, 0xb8, 0xd0, 0x10c, 0x150, 0x13c, 0x168, 0x154, 0x180, 0x16c, 0x198, 0x184, 0x1a4]) m.w32(t + o, F);
    m.w8(t + 0x19c, 0xff); m.w32(t + 0x1a0, F); m.w32(t + 0x1b0, F); m.w8(t + 0x1ac, 0xff);
    m.w32(t + 0x1f8, F); m.w32(t + 0x1f4, F); m.w8(t + 0x1f0, 0xff); m.w32(t + 0x20c, F); m.w8(t + 0x208, 0xff);
    m.w32(t + 0x200, 0xbf800000); m.w32(t + 0x204, F);
    m.w32(t + 0x21c, F); m.w32(t + 0x218, F); m.w8(t + 0x214, 0xff);
    m.w32(t + 0x22c, F); m.w32(t + 0x228, F); m.w8(t + 0x225, 0xff); m.w8(t + 0x224, 0xff);
    for (const o of [0x23c, 0x24c, 0x284, 0x294]) m.w32(t + o, F);
  });
  // 00975490: the stream position (ftell of +0xc) less the header length
  // (none when +0x430 is set, else the i16 +0x42e); -1 without a file.
  // The buffered bytes are flushed first (00975020).
  def(0x00975490, 0, 'u32', (R, ecx) => {
    const m = R.m, E = R.sp, s = u32(ecx);
    if (m.u32(s + 0xc) === 0) return 0xffffffff;
    at(R, E - 0xc, 0x00975020, s);
    const hdr = m.u8(s + 0x430) !== 0 ? 0 : i16(m.u16(s + 0x42e));
    return u32(R.env.ftell(m.u32(s + 0xc)) - hdr);
  });
  // 00974490 (float as its bits): written as 4 bytes (vf +0x20), byte-swapped
  // unless the stream's order (+4) is 1
  def(0x00974490, 1, 'u8', (R, ecx, v) => {
    const m = R.m, E = R.sp, s = u32(ecx);
    m.w32(E - 4, ecx);                          // push ecx (the slot is then the buffer)
    m.w32(E + 4, v);
    if (m.u32(s + 4) !== 1) {
      v = u32(v);
      m.w32(E - 4, v);
      const sw = u32(((v & 0xff) << 24) | ((v & 0xff00) << 8) | ((v >>> 8) & 0xff00) | (v >>> 24));
      m.w32(E + 4, sw);
    }
    return vat(R, E - 0x10, s, 0x20, u32(E + 4), 4);
  });
  // 00975820 (SI_SHORT_DATE vf3: stream): the two words +4 / +6, as u16
  def(0x00975820, 1, 'u8', (R, ecx, s) => {
    const m = R.m, E = R.sp, t = u32(ecx);
    at(R, E - 0x10, WR16, s, m.u16(t + 4));
    at(R, E - 0x10, WR16, s, m.u16(t + 6));
    return 1;
  });

  // -- id writers ----------------------------------------------------------------------
  // 007388a0 (this: the database at 00d54ec8; obj, stream, kind, text
  // flag): a text stream (+8 == 0) goes to 00732130 (obj, stream, flag);
  // a binary one gets the kind byte, then (kind 2: 00732130 with flag 0)
  // the object's id +8 (-1 without one), and for kind 1 vf +8 of the object
  def(0x007388a0, 4, 'u8', (R, ecx, obj, s, kind, flag) => {
    const m = R.m, E = R.sp;
    if (m.u8(u32(s) + 8) === 0) return at(R, E - 0x18, 0x00732130, ecx, obj, s, flag);
    kind &= 0xff;
    at(R, E - 0x14, WR8, s, kind);
    if (kind === 2) return at(R, E - 0x1c, 0x00732130, ecx, obj, s, 0);
    at(R, E - 0x14, WR32, s, u32(obj) !== 0 ? m.u32(u32(obj) + 8) : 0xffffffff);
    if (kind === 1 && u32(obj) !== 0) {
      const v = vat(R, E - 0x10, obj, 8);
      at(R, E - 0x14, WR32, s, v);
    }
    return 1;
  });
  // 007bd0e0 (id, stream): the competition with this id (00732240 on the
  // database) written by 007388a0 (kind 0)
  def(0x007bd0e0, 2, 'u8', (R, _c, id, s) => {
    const E = R.sp;
    const c = at(R, E - 0x14, 0x00732240, 0x00d54ec8, id, s, 0, 0);
    return at(R, E - 0x14, 0x007388a0, 0x00d54ec8, c, s, 0, 0);
  });
  // 00738360 / 00548270 (this: the database; obj, stream): the object's id
  // +8 (-1 without one) as u16 on a binary stream; a text stream goes to
  // 00732030 / 00414530 (tail jumps)
  function idU16(tail) {
    return (R, ecx, obj, s) => {
      const m = R.m, E = R.sp;
      if (m.u8(u32(s) + 8) === 0) return R.call(tail, ecx, obj, s);
      return at(R, E - 8, WR16, s, u32(obj) !== 0 ? m.u32(u32(obj) + 8) : 0xffffffff);
    };
  }
  def(0x00738360, 2, 'u8', idU16(0x00732030));
  def(0x00548270, 2, 'u8', idU16(0x00414530));
  // look-up in a global id table (the pointer at g; its +0x14 count of the first array at +0xc,
  // then the array its first word points at; vf +0x24); 0 for -1 or past
  // the end
  function byIndex(R, sp, g, i) {
    const m = R.m;
    if (u32(i) === 0xffffffff) return 0;
    const tbl = m.u32(g);
    if (i32(i) < m.i32(tbl + 0x14)) return u32(vat(R, sp, tbl + 0xc, 0x24, i));
    const a = m.u32(tbl);
    if (i32(i) < m.i32(a + 8)) return u32(vat(R, sp, a, 0x24, i));
    return 0;
  }
  const i32 = v => v | 0;
  // 00775720 (stream): the entries of the table 00d54ee0 at index +8 (by
  // 00738360), the objects +0xc / +0x10 (u16 ids on a binary stream,
  // 00414530 on a text one) and +0x14 (00548270); 0 at the first failure
  def(0x00775720, 1, 'u8', (R, ecx, s) => {
    const m = R.m, E = R.sp, t = u32(ecx);
    const e = byIndex(R, E - 0x10, 0x00d54ee0, m.u32(t + 8));
    if (!(at(R, E - 0x14, 0x00738360, 0x00d54ec8, e, s) & 0xff)) return 0;
    for (const o of [0xc, 0x10]) {
      const obj = m.u32(t + o);
      let ok;
      if (m.u8(u32(s) + 8) === 0) ok = at(R, E - 0x14, 0x00414530, 0x00d54ec8, obj, s);
      else ok = at(R, E - 0x10, WR16, s, obj !== 0 ? m.u32(obj + 8) : 0xffffffff);
      if (!(ok & 0xff)) return 0;
    }
    return (at(R, E - 0x14, 0x00548270, 0x00d54ec8, m.u32(t + 0x14), s) & 0xff) ? 1 : 0;
  });
  // 00783a00 (stream): the object +4 (vf +0xc), the table entry at index +0xc
  // (00d54ee0; 00738360), +0x10 (00775720), byte +0x28, the competitions
  // +0x2c / +0x30 (007388a0 kind 0), bytes +0x34 / +0x35, word +0x38. The
  // writers' results are not checked; returns 1.
  def(0x00783a00, 1, 'u8', (R, ecx, s) => {
    const m = R.m, E = R.sp, t = u32(ecx);
    vat(R, E - 0x10, t + 4, 0xc, s);
    const e = byIndex(R, E - 0x10, 0x00d54ee0, m.u32(t + 0xc));
    at(R, E - 0x14, 0x00738360, 0x00d54ec8, e, s);
    at(R, E - 0x10, 0x00775720, t + 0x10, s);
    at(R, E - 0x10, WR8, s, m.u8(t + 0x28));
    at(R, E - 0x1c, 0x007388a0, 0x00d54ec8, m.u32(t + 0x2c), s, 0, 0);
    at(R, E - 0x1c, 0x007388a0, 0x00d54ec8, m.u32(t + 0x30), s, 0, 0);
    at(R, E - 0x10, WR8, s, m.u8(t + 0x34));
    at(R, E - 0x10, WR8, s, m.u8(t + 0x35));
    at(R, E - 0x10, WR32, s, m.u32(t + 0x38));
    return 1;
  });
  // 0054db30 (stream): word +0, the objects +4 and +0xc (vf +0xc); returns 1
  def(0x0054db30, 1, 'u8', (R, ecx, s) => {
    const m = R.m, E = R.sp, t = u32(ecx);
    at(R, E - 0x10, WR32, s, m.u32(t));
    vat(R, E - 0x10, t + 4, 0xc, s);
    vat(R, E - 0x10, t + 0xc, 0xc, s);
    return 1;
  });
  // 007c1710 (index, stream): the entry of the table 00d54efc (0 for -1 or
  // past the end) written by 0072c4d0 (kind 0)
  def(0x007c1710, 2, 'u8', (R, _c, i, s) => {
    const m = R.m, E = R.sp;
    const e = byIndex(R, E - 8, 0x00d54efc, i);
    return at(R, E - 0x10, 0x0072c4d0, 0x00d54ec8, e, s, 0);
  });

  // a call whose stack arguments the caller has already stored (one of them
  // by value)
  function raw(R, sp, addr, ecx, ...args) {
    const s = R.sp;
    R.sp = u32(sp);
    try { return R.call(addr, ecx, ...args); } finally { R.sp = s; }
  }

  // 0072c4d0 (this: the database; comp, stream, kind): a competition
  // reference: the id (-1 and the kind byte for none); with a kind, the
  // kind byte | 4, vf +8 of comp and then its three linked objects (vf
  // +0x30 / +0x34 / +0x38 with 0): kind 3 by their vf +8, other kinds by
  // their id +8; kinds 2 and 8 (a text stream with the database flag +0xac
  // turns kind 0 into 8, and a comp whose vf +0x140 says so into 2) write
  // the three objects' own records (their vf +4 at +0xc, or the empty text
  // when there is none) and, for 8, the object vf +0x4c gives (0079c580 /
  // 0079c560). Returns 0 at the first failed write.
  // (what it calls saves its registers: the competition in esi, 0 for none)
  def(0x0072c4d0, 3, 'u8', (R, ecx, comp, s, kind) => B.withRegs(R, { ebp: u32(ecx), esi: u32(comp), edi: u32(s) }, () => {
    const m = R.m, E = R.sp, db = u32(ecx);
    s = u32(s); comp = u32(comp);
    m.w32(E + 0xc, kind);
    const text = m.u8(s + 8) === 0;
    if ((kind & 0xff) === 0 && text && m.u8(db + 0xac) !== 0) m.w8(E + 0xc, 8);
    if (comp === 0) {
      if (!(at(R, E - 0x50, WR32, s, 0xffffffff) & 0xff)) return 0;
      return (at(R, E - 0x50, WR8, s, m.u32(E + 0xc)) & 0xff) ? 1 : 0;
    }
    let bl;
    if ((u32(vat(R, E - 0x4c, comp, 0x140)) & 0xff) && text) {
      bl = m.u8(E + 0xc);
      if (bl !== 8 && m.u8(db + 0xac) !== 0) { m.w8(E + 0xc, 2); bl = 2; }
    } else bl = m.u8(E + 0xc);
    const S = u32(E - 0x38);
    at(R, E - 0x4c, 0x0097ac30, S);
    const fail = () => { at(R, E - 0x4c, 0x0097acb0, S); return 0; };
    const done = () => { at(R, E - 0x4c, 0x0097acb0, S); return 1; };
    if (!(at(R, E - 0x50, WR32, s, m.u32(comp + 8)) & 0xff)) return fail();
    if (bl === 0) return (at(R, E - 0x50, WR8, s, 0) & 0xff) ? done() : fail();
    if (!(at(R, E - 0x50, WR8, s, bl | 4) & 0xff)) return fail();
    if (!(at(R, E - 0x50, WR32, s, vat(R, E - 0x4c, comp, 8)) & 0xff)) return fail();
    if (bl !== 2 && bl !== 8) {
      const ref = (slot) => {
        if (u32(vat(R, E - 0x50, comp, slot, 0)) === 0) return 0xffffffff;
        const o = u32(vat(R, E - 0x50, comp, slot, 0));
        return bl === 3 ? vat(R, E - 0x4c, o, 8) : m.u32(o + 8);
      };
      if (!(at(R, E - 0x50, WR32, s, ref(0x30)) & 0xff)) return fail();
      if (!(at(R, E - 0x50, WR32, s, ref(0x34)) & 0xff)) return fail();
      const has = u32(vat(R, E - 0x50, comp, 0x38, 0)) !== 0;
      if (!(at(R, E - 0x50, WR8, s, has ? 1 : 0) & 0xff)) return fail();
      if (u32(vat(R, E - 0x50, comp, 0x38, 0)) === 0) return done();
      return (at(R, E - 0x50, WR32, s, ref(0x38)) & 0xff) ? done() : fail();
    }
    const T = u32(E - 0x2c);
    at(R, E - 0x4c, 0x00606830, T);
    const bad = () => { at(R, E - 0x4c, 0x00606b40, T); return fail(); };
    for (const slot of [0x30, 0x34, 0x38]) {
      const o = u32(vat(R, E - 0x50, comp, slot, T)) !== 0 ? u32(u32(vat(R, E - 0x50, comp, slot, T)) + 0xc) : S;
      if (!(u32(vat(R, E - 0x50, o, 4, s)) & 0xff)) return bad();
    }
    if (bl === 8) {
      let ok;
      if (u32(vat(R, E - 0x4c, comp, 0x4c)) !== 0) ok = at(R, E - 0x50, 0x0079c580, u32(vat(R, E - 0x50, comp, 0x4c)), s);
      else ok = at(R, E - 0x50, 0x0079c560, 0, s);
      if (!(ok & 0xff)) return bad();
    }
    at(R, E - 0x4c, 0x00606b40, T);
    return done();
  }));

  // 007c2b50 (stream, part, other, word): a competition record, every part
  // (part 0xff) or one: ids, words and bytes in a fixed order (see the
  // table), the sub-objects by 00783a00 / 0054db30 / their vf +0xc. Parts 7
  // and 0x11 take other's fields instead of this record's when other is
  // given and its value is larger (part 7: a signed compare of +0xb8;
  // part 0x11: a float compare of +0x200, as the FPU does it: not taken
  // when equal or unordered), with the word argument for the last word.
  // Returns 0 at the first failed write.
  def(0x007c2b50, 4, 'u8', (R, ecx, s, part, other, word) => {
    const m = R.m, E = R.sp, t = u32(ecx);
    s = u32(s); other = u32(other);
    part &= 0xff;
    const all = part === 0xff;
    if (!(at(R, E - 0x14, WR8, s, part) & 0xff)) return 0;
    const b8 = (p) => at(R, E - 0x18, WR8, s, m.u8(p));
    const w16 = (p) => at(R, E - 0x18, WR16, s, m.u16(p));
    const w32 = (p) => at(R, E - 0x18, WR32, s, m.u32(p));
    const id = (p) => at(R, E - 0x1c, 0x007bd0e0, t, m.u32(p), s);
    const c17 = (p) => at(R, E - 0x1c, 0x007c1710, t, m.u32(p), s);
    const g = (o) => at(R, E - 0x18, 0x00783a00, t + o, s);
    const d = (o) => at(R, E - 0x18, 0x0054db30, t + o, s);
    const v = (o) => vat(R, E - 0x18, t + o, 0xc, s);
    const wf = (p) => at(R, E - 0x18, 0x00974490, s, m.u32(p));
    const arg = () => at(R, E - 0x18, WR16, s, word);
    const grp = (k, steps) => {
      if (!all && part !== k) return true;
      for (const f of steps) if (!(f() & 0xff)) return false;
      return true;
    };
    const groups = [
      [0, [() => b8(t), () => {
        const c = at(R, E - 0x24, 0x00732240, 0x00d54ec8, m.u32(t + 4), s, 0, 0);
        return at(R, E - 0x24, 0x007388a0, 0x00d54ec8, c, s, 0, 0);
      }]],
      [1, [() => w16(t + 8), () => id(t + 0xc), () => w16(t + 0x10)]],
      [2, [() => w16(t + 0x14), () => id(t + 0x18), () => w16(t + 0x1c)]],
      [3, [() => w16(t + 0x20), () => id(t + 0x24), () => w16(t + 0x28)]],
      [4, [() => b8(t + 0x2d), () => id(t + 0x30), () => w16(t + 0x34), () => b8(t + 0x2c)]],
      [5, [() => w32(t + 0x38), () => g(0x3c)]],
      [6, [() => w32(t + 0x78), () => g(0x7c)]],
      [7, (other !== 0 && m.i32(other + 0xb8) > m.i32(t + 0xb8))
        ? [() => w32(other + 0xb8), () => id(other + 0xbc), arg]
        : [() => w32(t + 0xb8), () => id(t + 0xbc), () => w16(t + 0xc0)]],
      [8, [() => g(0xc4)]],
      [9, [() => g(0x100)]],
      [0xa, [() => d(0x13c), () => id(t + 0x150)]],
      [0xb, [() => d(0x154), () => id(t + 0x168)]],
      [0xc, [() => d(0x16c), () => id(t + 0x180)]],
      [0xd, [() => d(0x184), () => id(t + 0x198)]],
      [0xe, [() => b8(t + 0x19c), () => c17(t + 0x1a0), () => id(t + 0x1a4), () => w16(t + 0x1a8)]],
      [0xf, [() => g(0x1b4), () => b8(t + 0x1ac), () => c17(t + 0x1b0)]],
      [0x10, [() => b8(t + 0x1f0), () => c17(t + 0x1f4), () => id(t + 0x1f8), () => w16(t + 0x1fc)]],
      [0x11, null],
      [0x12, [() => b8(t + 0x214), () => c17(t + 0x218), () => id(t + 0x21c), () => w16(t + 0x220)]],
      [0x13, [() => c17(t + 0x228), () => b8(t + 0x225), () => id(t + 0x22c), () => w16(t + 0x230), () => b8(t + 0x224)]],
      [0x14, [() => v(0x234), () => g(0x240), () => c17(t + 0x23c)]],
      [0x15, [() => v(0x27c), () => g(0x288), () => c17(t + 0x284)]],
    ];
    for (const [k, steps0] of groups) {
      let steps = steps0;
      if (k === 0x11) {
        // the group's choice is made only when the group runs (the float
        // loads are the original's reads)
        if (!all && part !== k) continue;
        const o = other !== 0 && f32(m, other + 0x200) > f32(m, t + 0x200) ? other : 0;
        steps = o
          ? [() => b8(o + 0x208), () => c17(o + 0x204), () => wf(o + 0x200), () => id(o + 0x20c), arg]
          : [() => b8(t + 0x208), () => c17(t + 0x204), () => wf(t + 0x200), () => id(t + 0x20c), () => w16(t + 0x210)];
      }
      if (!grp(k, steps)) return 0;
    }
    return 1;
  });

  // 007c3660: the size of one competition record in the save (cached in
  // 00d553d0): a blank record (vftable c24a14, 006e5b70, every id -1 by
  // 007bc510) written whole (007c2b50 with part 0xff) to a temporary file
  // (FILE_STREAM 00401110 / 009750a0 mode 4, version 1), measured by the
  // stream position (00975490) before and after, then the file deleted
  // (00980720). The word written first is the record's +4, which nothing
  // sets: what the stack holds there (the original's uninitialised local).
  def(0x007c3660, 0, 'u32', (R) => {
    const m = R.m, E = R.sp;
    const cached = m.u32(0x00d553d0);
    if (cached !== 0) return cached;
    const FS = u32(E - 0x448), NAME = u32(E - 0x750), FT = u32(E - 0x770), FOLDER = u32(E - 0x760);
    const REC = u32(E - 0x714), T2 = u32(E - 0x794);
    at(R, E - 0x77c, 0x00401110, FS);
    at(R, E - 0x780, 0x00981770, NAME, 0xc24ae4);
    m.w32(FT, 0xab60ac);
    at(R, E - 0x780, 0x00401090, FT, 0xbfbb9c);
    at(R, E - 0x780, 0x009800e0, FOLDER, 0xeee4e0);
    m.w32(REC, 0xc24a14);
    at(R, E - 0x77c, 0x006e5b70, REC + 8);
    // the file type by value (0x10 bytes): a copy of FT
    m.w32(T2, 0xab534c); m.w32(T2, 0xab60ac);
    m.w32(T2 + 4, m.u32(FT + 4)); m.w32(T2 + 8, m.u32(FT + 8));
    m.w32(E - 0x754, T2);
    m.w16(T2 + 0xc, m.u16(FT + 0xc));
    // the stack arguments: folder, name, the file type (by value), mode 4,
    // version 1, 0
    m.w32(E - 0x79c, FOLDER); m.w32(E - 0x798, NAME);
    m.w32(E - 0x784, 4); m.w32(E - 0x780, 1); m.w32(E - 0x77c, 0);
    const finish = () => {
      at(R, E - 0x77c, 0x006e5e10, REC + 8);
      m.w32(REC, 0xab534c);
      at(R, E - 0x77c, 0x0097f700, FOLDER);
      m.w32(FT, 0xab534c); m.w32(NAME, 0xab534c);
      at(R, E - 0x77c, 0x00401170, FS);
    };
    if (!(raw(R, E - 0x7a0, 0x009750a0, FS, FOLDER, NAME, T2, 4, 1, 0) & 0xff)) { finish(); return 0; }
    at(R, E - 0x77c, 0x007bc510, REC + 8);
    const p0 = u32(at(R, E - 0x77c, 0x00975490, FS));
    if (at(R, E - 0x780, WR16, FS, m.u32(REC + 4)) & 0xff) at(R, E - 0x78c, 0x007c2b50, REC + 8, FS, 0xffffffff, 0, 0);
    const p1 = u32(at(R, E - 0x77c, 0x00975490, FS));
    m.w32(0x00d553d0, u32(p1 - p0));
    at(R, E - 0x784, 0x00980720, FOLDER, NAME, FT);
    finish();
    return m.u32(0x00d553d0);
  }, { keepDead: true });

  // 007d18f0 / 007d1aa0 (name, then by value: a text 0x3c, a file type
  // 0x10): a file-set object: base 00980d00, two texts (+0xc, +0x48) set
  // from the given text, the file type +0x84 (vftable ab60ac, 00401090,
  // then 0048c9c0 from the by-value one), an empty list +0x98, the name
  // (0097f770); each text then gets the suffix string (0097cd70 of bfcf48 /
  // bfcf44) by 0097cf50 / 0097bb70 / 009817b0. The record size +0x94 is
  // 0x16 for 007d18f0 and measured (007c3660) for 007d1aa0.
  function fileSet(measure) {
    return (R, ecx, name) => {
      const m = R.m, E = R.sp, t = u32(ecx);
      const edi = t + 0xc, ebx = t + 0x48, ebp = t + 0x84;
      const S = u32(E - 0x24), TMP = u32(E - 0x18);
      at(R, E - 0x3c, 0x00980d00, t);
      at(R, E - 0x40, 0x00981770, edi, 0xab6849);
      at(R, E - 0x40, 0x00981770, ebx, 0xab6849);
      m.w32(ebp, 0xab60ac);
      at(R, E - 0x40, 0x00401090, ebp, 0xaced9c);
      m.w32(t + 0x9c, 0); m.w32(t + 0xa0, 0); m.w32(t + 0x98, 0xaf49a8); m.w32(t + 0xa4, 0);
      at(R, E - 0x3c, 0x0097ac30, S);
      at(R, E - 0x40, 0x0097f770, t, name);
      at(R, E - 0x40, 0x0048c9c0, ebp, u32(E + 0x48));
      at(R, E - 0x40, 0x00981660, edi, u32(E + 8));
      at(R, E - 0x40, 0x00981660, ebx, u32(E + 8));
      m.w8(t + 0xa8, 0);
      for (const [dst, suf] of [[edi, 0xbecf48], [ebx, 0xbecf44]]) {
        at(R, E - 0x40, 0x0097cf50, S, dst);
        let p = u32(at(R, E - 0x40, 0x0097cd70, TMP, suf));
        p = p !== 0 ? u32(p + 4) : 0;
        at(R, E - 0x40, 0x0097bb70, S, p);
        at(R, E - 0x3c, 0x0097acb0, TMP);
        at(R, E - 0x40, 0x009817b0, dst, S);
      }
      m.w32(t + 0x94, measure ? at(R, E - 0x3c, 0x007c3660, 0) : 0x16);
      at(R, E - 0x3c, 0x0097acb0, S);
      return t;
    };
  }
  def(0x007d18f0, 20, 'u32', fileSet(false));
  def(0x007d1aa0, 20, 'u32', fileSet(true), { keepDead: true });
  // 007b24f0: W1-J3's port (game-rules-comps.js, a +J2 row there), registered by
  // src/test/game-dbj2-link.js
  // 008c2ec0: one 0x40-byte slot cleared (id -1)
  def(0x008c2ec0, 0, 'u32', (R, t) => {
    const m = R.m;
    m.w32(t + 4, 0xffffffff);
    m.w8(t + 8, 0); m.w8(t + 9, 0); m.w16(t + 0xa, 0);
    for (let o = 0xc; o <= 0x22; o++) m.w8(t + o, 0);
    m.w32(t + 0x2c, 0); m.w16(t + 0x24, 0); m.w16(t + 0x26, 0); m.w16(t + 0x28, 0);
    for (let o = 0x30; o <= 0x3c; o++) m.w8(t + o, 0);
    return 0;
  });
  // 008c3870: a 0x688-byte team slot cleared (id -1, byte +8 = 0xb), then its
  // 0x17 sub-slots (+0xc8, 0x40 apart) by 008c2ec0
  def(0x008c3870, 0, 'u32', (R, ecx) => {
    const m = R.m, E = R.sp, t = u32(ecx);
    m.w32(t + 4, 0xffffffff); m.w8(t + 8, 0xb);
    for (let o = 9; o <= 0x19; o++) m.w8(t + o, 0);
    for (let o = 0x1a; o <= 0x2a; o += 2) m.w16(t + o, 0);
    for (let o = 0x2c; o <= 0x7c; o += 4) m.w32(t + o, 0);
    m.w32(t + 0x84, 0); m.w8(t + 0x88, 0);
    for (let i = 0; i < 0xb; i++) { m.w16(t + 0x8a + 2 * i, 0); m.w16(t + 0xa0 + 2 * i, 0); }
    m.w32(t + 0xb8, 0); m.w32(t + 0xbc, 0xffffffff);
    m.w16(t + 0xc0, 0); m.w16(t + 0xc2, 0); m.w16(t + 0xc4, 0); m.w16(t + 0xc6, 0);
    let eax = 0;
    for (let i = 0, p = t + 0xc8; i < 0x17; i++, p += 0x40) eax = at(R, E - 4, 0x008c2ec0, u32(p));
    return eax;
  });
  // 008c37e0: a team slot's constructor: vftable c425d8, three words 0,
  // the 0x17 sub-slots (+0xc8, 0x40 bytes, 008c2740) by 00a400ac
  def(0x008c37e0, 0, 'u32', (R, ecx) => {
    const m = R.m, E = R.sp, t = u32(ecx);
    m.w32(t, 0xc425d8); m.w32(t + 0x7c, 0); m.w32(t + 0x80, 0); m.w32(t + 0x84, 0);
    at(R, E - 0x2c, 0x00a400ac, 0, t + 0xc8, 0x40, 0x17, 0x008c2740, 0x0081afc0);
    return t;
  });
  // 008c3ba0 (load, keep): reset the planner: with load, 007b1650 on the
  // rule object +4; with keep, the global 00d55984 = 0; the
  // counters and ids cleared, both team slots by 008c3870 (the loop count
  // lives in the first argument's slot, as in the original), the 0x32
  // entries from +0xf0 (0x18 apart) cleared, ids -1
  def(0x008c3ba0, 2, null, (R, ecx, load, keep) => {
    const m = R.m, E = R.sp, t = u32(ecx);
    m.w8(t + 0xe9, 1);
    if ((load & 0xff) !== 0) at(R, E - 0x10, 0x007b1650, t + 4);
    if ((keep & 0xff) !== 0) m.w8(0x00d55984, 0);
    for (let o = 0x78; o <= 0xcc; o += 4) m.w32(t + o, 0);
    for (const o of [0xd0, 0xd4, 0xd8, 0xdc]) m.w32(t + o, 0xffffffff);
    m.w8(t + 0x59c, 0); m.w8(t + 0xe0, 1); m.w8(t + 0x71, 0);
    m.w16(t + 0xe2, 0x5a); m.w16(t + 0xe4, 0); m.w16(t + 0xe6, 0); m.w8(t + 0xe8, 0);
    m.w32(E + 4, 2);
    for (let p = t + 0x5a0; ; p += 0x688) {
      at(R, E - 0x14, 0x008c3870, u32(p));
      const n = u32(m.u32(E + 4) - 1);
      m.w32(E + 4, n);
      if (n === 0) break;
    }
    for (let i = 0, a = t + 0xf1; i < 0x32; i++, a += 0x18) {
      m.w8(a - 1, 0xff); m.w8(a, 0xff); m.w8(a + 1, 0); m.w32(a + 3, 0); m.w8(a + 7, 0);
      m.w32(a + 0xb, 0xffffffff); m.w32(a + 0xf, 0xffffffff);
    }
    m.w32(t + 0x12b8, 0xffffffff); m.w16(t + 0x12b4, 0); m.w16(t + 0x12b6, 0xffff);
  });
  // 008c4360: the planner's constructor: vftable c42614, the rule object +4
  // (007b24f0, vftable beeff8, its ids -1), the 0x32 entries +0xec (0x18
  // bytes, 008c1bb0) and the two team slots +0x5a0 (0x688 bytes, 008c37e0)
  // by 00a400ac, four bytes +0x12b0, then the reset 008c3ba0 (0, 0)
  def(0x008c4360, 0, 'u32', (R, ecx) => {
    const m = R.m, E = R.sp, t = u32(ecx), r = t + 4;
    m.w32(t, 0xc42614);
    at(R, E - 0x20, 0x007b24f0, r);
    m.w32(r, 0xbeeff8);
    const a = r + 0x6e;
    for (const o of [-2, -3, -4, -5, -6]) m.w8(a + o, 0xff);
    m.w8(a - 1, 0);
    for (const o of [4, 3, 2, 1, 0]) m.w8(a + o, 0xff);
    m.w8(a + 5, 0);
    m.w32(r + 0x64, 0xffffffff);
    at(R, E - 0x34, 0x00a400ac, 0, t + 0xec, 0x18, 0x32, 0x008c1bb0, 0x0081afc0);
    at(R, E - 0x34, 0x00a400ac, 0, t + 0x5a0, 0x688, 2, 0x008c37e0, 0x008c2750);
    m.w8(t + 0x12b0, 0); m.w8(t + 0x12b1, 0); m.w8(t + 0x12b2, 0xe); m.w8(t + 0x12b3, 0);
    at(R, E - 0x28, 0x008c3ba0, t, 0, 0);
    return t;
  });
  // 007af030 (both): how many of the object's entries (i8 count +0x14; the
  // array +0xc, vf +0x24) have a +0xc and byte +0x14 set (with both: byte
  // +0x15 too). The entry index is passed as a whole dword whose upper
  // bytes are what the stack held in the counter's slot (the original's
  // uninitialised local).
  def(0x007af030, 1, 'u8', (R, ecx, both) => {
    const m = R.m, E = R.sp, t = u32(ecx);
    let n = 0;
    m.w8(E - 5, 0);
    m.w8(E - 4, 0);
    if (i8(m.u8(t + 0x14)) <= 0) return 0;
    let bl = 0;
    do {
      const e = u32(vat(R, E - 0x1c, t + 0xc, 0x24, m.u32(E - 4)));
      if (m.u32(e + 0xc) !== 0) {
        let c;
        if ((both & 0xff) !== 0) c = m.u8(e + 0x14) !== 0 ? m.u8(e + 0x15) : 0;
        else c = m.u8(e + 0x14);
        if (c !== 0) { n = (n + 1) & 0xff; m.w8(E - 5, n); }
      }
      bl = (bl + 1) & 0xff;
      m.w8(E - 4, bl);
    } while (i8(bl) < i8(m.u8(t + 0x14)));
    return m.u8(E - 5);
  });
  // 007df5f0: the fixture planner object: the planner +0x38 (008c4360), an
  // empty list +0x12f8, four 0x10-byte slots +0x1308 (004df1b0); then the
  // match-day budget +0 from the counts 007af030 gives for the registry
  // entry 009824d0 returns (key: byte 00d0d30c), by the game mode byte
  // 00d54fc8: mode 0 (4a - b + c) * 250 within 1500..3000, mode 2
  // (8a - b + c) * 500 within 2250..7500, else (5a - b + c) * 400 within
  // 2250..4500 (a, b: counts with both = 1, c: with 0); +0x12f4 = 0,
  // +0xa0 = -1.
  def(0x007df5f0, 0, 'u32', (R, ecx) => {
    const m = R.m, E = R.sp, t = u32(ecx);
    at(R, E - 0x24, 0x008c4360, t + 0x38);
    m.w32(t + 0x12fc, 0); m.w32(t + 0x1300, 0); m.w32(t + 0x12f8, 0xc2676c); m.w32(t + 0x1304, 0);
    at(R, E - 0x38, 0x00a400ac, 0, t + 0x1308, 0x10, 4, 0x004df1b0, 0x004df1d0);
    const key = m.u8(0x00d0d30c);
    const reg = u32(at(R, E - 0x28, 0x009824d0, 0, key));
    // 009824d0 pushes its argument zero-extended (when the registry is
    // there); 007af030 reads that slot back as the upper bytes of its index
    if (m.u32(0x00eee4fc) !== 0) m.w32(E - 0x2c, key);
    const cnt = (b) => i8(at(R, E - 0x28, 0x007af030, reg, b));
    const mode = m.u8(0x00d54fc8);
    let v;
    if (mode === 0) {
      v = cnt(1) * 4; v -= cnt(1); v += cnt(0); v *= 0xfa;
      v = v < 0x5dc ? 0x5dc : v > 0xbb8 ? 0xbb8 : v;
    } else if (mode === 2) {
      v = cnt(1) * 8; v -= cnt(1); v += cnt(0); v *= 0x1f4;
      v = v < 0x8ca ? 0x8ca : v > 0x1d4c ? 0x1d4c : v;
    } else {
      v = cnt(1) * 5; v -= cnt(1); v += cnt(0); v *= 0x190;
      v = v < 0x8ca ? 0x8ca : v > 0x1194 ? 0x1194 : v;
    }
    m.w16(t, v);
    m.w32(t + 0x12f4, 0);
    m.w32(t + 0xa0, 0xffffffff);
    return t;
  });

  // -- 007d5000: the competition manager's constructor -------------------------------------
  // 007d7600 (0); the date +0x5f8, words and the list +0x604; 0x2dc 0x10-byte
  // slots +0x614 (007ceca0); the two file sets +0x33d8 (007d18f0) and +0x3484
  // (007d1aa0), each given a folder (009800e0 of eee4e0, destroyed after),
  // a text (00981770 of c26378 / c26368) and a file type (00401090 of
  // ab6258) by value; then the owned objects: +0x5dc (0x24, 007f0580),
  // +0x5e0 (0x28), +0x5e4 (1 byte), +0x5d4 (0x1348, 007df5f0), +0x5d8 (0x18,
  // 007caf60), +0x5e8 (0x2c), +0x5ec (0x38), +0x5f0 (0x64, 007f62e0),
  // +0x5f4 (0x30); finally the global reset 007fd4e0.
  def(0x007d5000, 1, 'u32', (R, ecx) => {
    const m = R.m, E = R.sp, t = u32(ecx);
    m.w32(E - 0x24, t);
    at(R, E - 0x3c, 0x007d7600, t, 0);
    m.w32(t + 0x5f8, 0xab53bc); m.w16(t + 0x5fe, 0x76c); m.w16(t + 0x5fc, 0);
    m.w32(t + 0x608, 0); m.w16(t + 0x60c, 0); m.w16(t + 0x610, 0); m.w32(t + 0x604, 0xc262dc);
    at(R, E - 0x4c, 0x00a400ac, 0, t + 0x614, 0x10, 0x2dc, 0x007ceca0, 0x00724ea0);
    const A = u32(E - 0x44), B = u32(E - 0x80), C = u32(E - 0x18);
    for (const [f, o, text, sa, sb] of [[0x007d18f0, 0x33d8, 0xc26378, 0x20, 0x1c], [0x007d1aa0, 0x3484, 0xc26368, 0x1c, 0x20]]) {
      m.w32(E - sa, A);
      m.w32(A, 0xab534c); m.w32(A, 0xab60ac);
      at(R, E - 0x4c, 0x00401090, A, 0xab6258);
      m.w32(E - sb, B);
      at(R, E - 0x88, 0x00981770, B, text);
      const folder = at(R, E - 0x88, 0x009800e0, C, 0xeee4e0);
      at(R, E - 0x88, f, t + o, folder);
      at(R, E - 0x38, 0x0097f700, C);
    }
    m.w16(t + 0x33d4, 0); m.w16(t + 0x600, 0);
    const NEW = n => u32(at(R, E - 0x3c, 0x009740c0, null, n));
    let p = NEW(0x24);
    m.w32(E - 0x1c, p);
    m.w32(t + 0x5dc, p !== 0 ? u32(at(R, E - 0x38, 0x007f0580, p)) : 0);
    p = NEW(0x28);
    if (p !== 0) {
      m.w32(p + 4, 0); m.w32(p + 8, 0); m.w32(p + 0xc, 0); m.w32(p, 0xc2615c);
      m.w32(p + 0x10, 0xab53bc); m.w16(p + 0x16, 0x76c); m.w16(p + 0x14, 0);
      m.w32(p + 0x1c, 0); m.w32(p + 0x20, 0); m.w32(p + 0x24, 0); m.w32(p + 0x18, 0xc2618c);
    }
    m.w32(t + 0x5e0, p);
    m.w32(t + 0x5e4, NEW(1));
    p = u32(at(R, E - 0x40, 0x009740c0, null, 0x1348));
    m.w32(E - 0x1c, p);
    m.w32(t + 0x5d4, p !== 0 ? u32(at(R, E - 0x38, 0x007df5f0, p)) : 0);
    p = NEW(0x18);
    m.w32(E - 0x1c, p);
    m.w32(t + 0x5d8, p !== 0 ? u32(at(R, E - 0x38, 0x007caf60, p)) : 0);
    p = NEW(0x2c);
    if (p !== 0) {
      m.w32(p, 0xc259fc); m.w32(p + 4, 0); m.w16(p + 8, 0); m.w32(p + 0x10, 0); m.w16(p + 0x14, 0); m.w16(p + 0x18, 0);
      m.w32(p + 0xc, 0xc261bc); m.w32(p + 0x1c, 0xab53bc); m.w16(p + 0x22, 0x76c); m.w16(p + 0x20, 0);
      m.w32(p + 0x24, 0xab53bc); m.w16(p + 0x2a, 0x76c); m.w16(p + 0x28, 0);
    }
    m.w32(t + 0x5e8, p);
    p = NEW(0x38);
    if (p !== 0) {
      m.w32(p + 4, 0); m.w32(p + 8, 0); m.w32(p + 0xc, 0); m.w32(p, 0xc261ec);
      m.w32(p + 0x18, 0); m.w16(p + 0x1c, 0); m.w16(p + 0x20, 0); m.w32(p + 0x14, 0xc2621c);
      m.w32(p + 0x2c, 0); m.w8(p + 0x30, 0); m.w8(p + 0x34, 0); m.w32(p + 0x28, 0xc2624c); m.w32(p + 0x10, 0);
    }
    m.w32(t + 0x5ec, p);
    p = NEW(0x64);
    m.w32(E - 0x1c, p);
    m.w32(t + 0x5f0, p !== 0 ? u32(at(R, E - 0x38, 0x007f62e0, p)) : 0);
    p = NEW(0x30);
    if (p !== 0) {
      m.w32(p + 4, 0); m.w8(p + 8, 0); m.w32(p, 0xc25c58); m.w8(p + 0xc, 0);
      m.w32(p + 0x14, 0); m.w16(p + 0x18, 0); m.w16(p + 0x1c, 0); m.w32(p + 0x10, 0xc2627c);
      m.w32(p + 0x24, 0); m.w16(p + 0x28, 0); m.w16(p + 0x2c, 0); m.w32(p + 0x20, 0xc262ac);
    }
    m.w32(t + 0x5f4, p);
    at(R, E - 0x38, 0x007fd4e0, 0);
    return t;
  }, { keepDead: true });


  // ===================================================================================
  // W1-J2b: the rule-group load itself (007b0e80, 007b0730) and its small callees
  // ===================================================================================
  // 004359b0: the byte +0x10d (al)
  def(0x004359b0, 0, 'u8', (R, ecx) => R.m.u8(u32(ecx) + 0x10d));
  // 007ce650: the object +0x5f4
  def(0x007ce650, 0, 'u32', (R, ecx) => R.m.u32(u32(ecx) + 0x5f4));
  // 00982d40 (one argument): answers 0 (al)
  def(0x00982d40, 1, 'u8', () => 0);
  // 007a6d40 (v): a group's level byte: +0x14 when the group is not fixed
  // (+8 == 0), and the byte of whichever object it has (+0xc: +0xbf, else
  // +0x10: +0x5c)
  def(0x007a6d40, 1, null, (R, ecx, v) => {
    const m = R.m, t = u32(ecx);
    v &= 0xff;
    if (m.u8(t + 8) === 0) m.w8(t + 0x14, v);
    const a = m.u32(t + 0xc);
    if (a !== 0) { m.w8(a + 0xbf, v); return; }
    const b = m.u32(t + 0x10);
    if (b !== 0) m.w8(b + 0x5c, v);
  });
  // 007b7bc0 (i, k): the group's i-th competition (i8 i within 0 .. i8
  // count +0x78; else 0): with k > -1 the stage object 007b60b0 gives, when
  // there is one and k is below its vf +0x70, answers by its vf +0x74 (k);
  // otherwise the list +0x70 by index (vf +0x24). The index and k are
  // passed on as the whole dwords received.
  def(0x007b7bc0, 2, 'u32', (R, ecx, i, k) => {
    const m = R.m, E = R.sp, t = u32(ecx);
    i = u32(i); k = u32(k);
    if (i8(i) < 0 || i8(i) >= i8(m.u8(t + 0x78))) return 0;
    if (i8(k) > -1) {
      const st = u32(at(R, E - 0x14, 0x007b60b0, t, i));
      if (st !== 0) {
        const n = vat(R, E - 0x10, st, 0x70);
        if (i8(k) < i8(n)) return vat(R, E - 0x14, st, 0x74, k);
      }
    }
    return vat(R, E - 0x14, t + 0x70, 0x24, i);
  });
  // 007d01d0: for every entry of the table 00d54ee0 (the array its first
  // word points at, vf +0x24) that vf +0x1c (1) accepts, each of its
  // competitions (007b7bc0 with -1; count i8 +0x78) that vf +0x48 says
  // takes part is linked back: vf +0x20's object +0xc gets the entry (vf
  // +4). The competition index is passed as a whole dword whose upper
  // bytes are what the stack held in the counter's slot (the original's
  // uninitialised local).
  def(0x007d01d0, 0, null, (R) => {
    const m = R.m, E = R.sp;
    const tbl = m.u32(0x00d54ee0);
    m.w32(E - 4, tbl);
    let n = m.i32(m.u32(tbl) + 8);
    for (let k = 0; k < n; k++) {
      const arr = m.u32(tbl);
      const ent = k < m.i32(arr + 8) ? u32(vat(R, E - 0x20, arr, 0x24, k)) : 0;
      if (u32(vat(R, E - 0x20, ent, 0x1c, 1)) & 0xff) {
        let bl = 0;
        m.w8(E - 8, bl);
        if (i8(m.u8(ent + 0x78)) > 0) {
          do {
            const c = u32(at(R, E - 0x24, 0x007b7bc0, ent, m.u32(E - 8), 0xffffffff));
            if (c !== 0 && (u32(vat(R, E - 0x1c, c, 0x48)) & 0xff)) {
              const o = u32(vat(R, E - 0x1c, c, 0x20));
              vat(R, E - 0x20, o + 0xc, 4, ent);
            }
            bl = (bl + 1) & 0xff;
            m.w8(E - 8, bl);
          } while (i8(bl) < i8(m.u8(ent + 0x78)));
        }
      }
      n = m.i32(m.u32(tbl) + 8);
    }
  });
  // 007f1bc0 (list, _): a new competition (pool slot 0x11c: 007bb480 with id
  // 0x19867, type 9, n 1; vftables c27164 / c27154; byte +0x63 = 1) kept
  // at this +0 and added to list (vf +4)
  def(0x007f1bc0, 2, null, (R, ecx, list) => {
    const m = R.m, E = R.sp, t = u32(ecx);
    let c = u32(at(R, E - 0x20, 0x0071d440, 0, 0x11c));
    m.w32(E - 0x10, c);
    if (c !== 0) {
      at(R, E - 0x28, 0x007bb480, c, 0x19867, 9, 1);
      m.w32(c, 0xc27164); m.w32(c + 0xc, 0xc27154); m.w8(c + 0x63, 1);
    }
    m.w32(t, c);
    vat(R, E - 0x20, list, 4, c);
  });
  // 007ce3f0 (list, b): the object +0x5f0 adds its competition (007f1bc0
  // with list, b), then a second new competition (pool slot 0x11c: 007bb480
  // with id 0x1bf7a, type 9, n -1; vftables c258a4 / c25894) is added to
  // list (vf +4). The pool slot overwrites b's stack slot, as in the
  // original.
  def(0x007ce3f0, 2, null, (R, ecx, list, b) => {
    const m = R.m, E = R.sp, t = u32(ecx);
    at(R, E - 0x20, 0x007f1bc0, m.u32(t + 0x5f0), list, b);
    const c = u32(at(R, E - 0x1c, 0x0071d440, 0, 0x11c));
    m.w32(E + 8, c);
    if (c !== 0) {
      at(R, E - 0x24, 0x007bb480, c, 0x1bf7a, 9, 0xffffffff);
      m.w32(c, 0xc258a4); m.w32(c + 0xc, 0xc25894);
      vat(R, E - 0x1c, list, 4, c);
    }
  });

  // 007b0730 (folder): load the rule groups' competitions. A temporary
  // competition list (vftable aeb9f0) and a file stream are kept in the
  // frame. The competition manager (0x3530 bytes, 007d5000; its argument
  // is the registry entry's byte +0x10d in al over the upper bytes of the
  // allocation in eax) goes to +8; every group (i8 count +0x14, array +0xc
  // vf +0x24) whose byte +0x14 is set sets up its competitions (007a6990)
  // into the list; the manager adds its own (007ce3f0); the list is linked
  // into the database (00730ae0). The manager then loads its data
  // (007d0dd0); the rules file (name c20f6c, type adda74, mode 3) is opened
  // and each group reads its part (007aa150); then 007d01d0, and the
  // fixture object (007ce650) is set up (007f9e00). Returns 1, or 0 when
  // the load or the open fails (the open failure is reported by 00981500).
  // The group index is passed as a whole dword: its upper bytes are those
  // of the manager pointer kept in the same slot, as in the original.
  def(0x007b0730, 1, 'u8', (R, ecx, folder) => {
    const m = R.m, E = R.sp, t = u32(ecx);
    const L = u32(E - 0x494), FS = u32(E - 0x448), N = u32(E - 0x484), T = u32(E - 0x4c4), IX = u32(E - 0x498);
    m.w32(L, 0xaeb9f0); m.w32(L + 4, 0); m.w32(L + 8, 0);
    at(R, E - 0x4ac, 0x00401110, FS);
    const reg = u32(at(R, E - 0x4b0, 0x009824d0, 0, m.u8(0x00d0d309)));
    const mgr = u32(at(R, E - 0x4b4, 0x009740c0, null, 0x3530));
    m.w32(IX, mgr);
    let r = 0;
    if (mgr !== 0) {
      const al = at(R, E - 0x4ac, 0x004359b0, reg) & 0xff;
      r = u32(at(R, E - 0x4b0, 0x007d5000, mgr, u32((mgr & ~0xff) | al)));
    }
    m.w32(t + 8, r);
    const groups = (f) => {
      let bl = 0;
      m.w8(IX, 0);
      if (i8(m.u8(t + 0x14)) <= 0) return;
      do {
        f(u32(vat(R, E - 0x4b0, t + 0xc, 0x24, m.u32(IX))));
        bl = (bl + 1) & 0xff;
        m.w8(IX, bl);
      } while (i8(bl) < i8(m.u8(t + 0x14)));
    };
    // W1-Z4: the group setups run with ebx = the manager (the register
    // shadow, docs/game-heap.md 48): 0074ff40 / 007e5dc0 / 00401050 under
    // them push it where 007d6d40 later copies three of its bytes
    groups(g => { if (m.u8(g + 0x14) !== 0) B.withRegs(R, { ebx: mgr }, () => at(R, E - 0x4b0, 0x007a6990, g, L)); });
    at(R, E - 0x4b4, 0x007ce3f0, m.u32(t + 8), L, 1);
    at(R, E - 0x4b4, 0x00730ae0, 0x00d54ec8, L, 1);
    const cleanup = () => {
      at(R, E - 0x4ac, 0x00975390, FS);
      const p = m.u32(L + 4);
      m.w32(FS, 0xab535c);
      m.w32(L, 0xaeb9f0);
      if (p !== 0) FREE(R, p);
    };
    if (!(at(R, E - 0x4b0, 0x007d0dd0, m.u32(t + 8), folder) & 0xff)) {
      m.w32(FS, 0xab5384);
      cleanup();
      return 0;
    }
    // the open's stack arguments: folder, name, the file type by value,
    // mode 3, 0, 0
    m.w32(E - 0x4ac, 0); m.w32(E - 0x4b0, 0); m.w32(E - 0x4b4, 3);
    m.w32(E - 0x488, T);
    m.w32(T, 0xab534c); m.w32(T, 0xab60ac);
    at(R, E - 0x4cc, 0x00401090, T, 0xadda74);
    const name = u32(at(R, E - 0x4cc, 0x00981770, N, 0xc20f6c));
    m.w32(E - 0x4c8, name); m.w32(E - 0x4cc, folder);
    if (!(raw(R, E - 0x4d0, 0x009750a0, FS, folder, name, T, 3, 0, 0) & 0xff)) {
      at(R, E - 0x4b8, 0x00981500, 0, 1, 0xc20fe0, 0);
      m.w32(FS, 0xab5384);
      cleanup();
      return 0;
    }
    groups(g => at(R, E - 0x4b8, 0x007aa150, g, FS, folder, t));
    at(R, E - 0x4ac, 0x00975390, FS);
    at(R, E - 0x4ac, 0x007d01d0, m.u32(t + 8));
    const fx = u32(at(R, E - 0x4ac, 0x007ce650, m.u32(t + 8)));
    at(R, E - 0x4ac, 0x007f9e00, fx);
    m.w32(FS, 0xab5384);
    cleanup();
    return 1;
  });

  // 007b0e80 (folder): RULE_GROUP_MANAGER::load. A file stream in the frame;
  // an old competition manager (+8) is destroyed (007d5590) and freed; the
  // groups emptied (vf +0x18 with 1, 1), +0x18 = 0, the version 00d24744 =
  // 0xb, the list +0x1c cleared (007b0af0), +0x2c / +0x30 = 0. Without the
  // rule file (name c20fd4: folder vf +0x10) or when it does not open (type
  // adda74, mode 3) the failure is reported (00981500) and 0 returned. The
  // file's version (the stream's word +0x42a) goes to 00d24740, and to
  // 00d24744 unless 6 or more (then read: 009741e0); from version 4 a group
  // count byte; the group settings are read (007aff50, 1); a count that
  // differs from +0x14 (and is not 0xff) fails. Then records up to a 0xff
  // tag: (tag; tag 9: an id, and from version 2 a level byte; others level
  // 0): the first group whose byte +0x2d is the tag (tag 9: and whose +0xc
  // gives the id by vf +8) is selected (007a6d40 with 1) and its +0x28
  // object's byte +6 set to the level; no group: reported. Finally the
  // stream is closed and the rule groups loaded (007b0730); on success +0x18
  // = 1 and folder vf +0xc. The group index is passed as a whole dword
  // whose upper bytes are those of the file type pointer kept in the same
  // slot; a tag-9 record from a version below 2 keeps the previous level.
  def(0x007b0e80, 1, 'u8', (R, ecx, folder) => {
    const m = R.m, E = R.sp, t = u32(ecx);
    folder = u32(folder);
    const FS = u32(E - 0x448), N = u32(E - 0x484), T = u32(E - 0x4c0);
    const CNT = u32(E - 0x492), TAG = u32(E - 0x493), LVL = u32(E - 0x491), IX = u32(E - 0x490), ID = u32(E - 0x488);
    at(R, E - 0x4a8, 0x00401110, FS);
    const old = m.u32(t + 8);
    m.w8(CNT, 0xff);
    if (old !== 0) {
      at(R, E - 0x4a8, 0x007d5590, old);
      at(R, E - 0x4ac, 0x009740b0, null, old);
      m.w32(t + 8, 0);
    }
    const ebp = t + 0xc;
    vat(R, E - 0x4b0, ebp, 0x18, 1, 1);
    m.w8(t + 0x18, 0);
    m.w16(0x00d24744, 0xb);
    at(R, E - 0x4a8, 0x007b0af0, t + 0x1c);
    m.w32(t + 0x2c, 0); m.w32(t + 0x30, 0);
    const name = u32(at(R, E - 0x4ac, 0x00981770, N, 0xc20fd4));
    const have = u32(vat(R, E - 0x4ac, folder, 0x10, name)) & 0xff;
    m.w8(E - 0x489, have ? 0 : 1);
    m.w32(E - 0x4a8, 0);
    const report = (msg) => at(R, E - 0x4b4, 0x00981500, 0, 1, msg, 0);
    const fail = () => { at(R, E - 0x4a8, 0x00401170, FS); return 0; };
    if (!have) {
      report(0xc2115c);
      m.w32(FS, 0xab5384);
      at(R, E - 0x4a8, 0x00975390, FS);
      return 0;
    }
    m.w32(E - 0x4ac, 0); m.w32(E - 0x4b0, 3);
    m.w32(E - 0x490, T);
    m.w32(T, 0xab534c); m.w32(T, 0xab60ac);
    at(R, E - 0x4c8, 0x00401090, T, 0xadda74);
    const nm = u32(at(R, E - 0x4c8, 0x00981770, N, 0xc20fd4));
    m.w32(E - 0x4c4, nm); m.w32(E - 0x4c8, folder);
    const ok = raw(R, E - 0x4cc, 0x009750a0, FS, folder, nm, T, 3, 0, 0) & 0xff;
    m.w32(N, 0xab534c);
    if (!ok) { report(0xc21124); return fail(); }
    const ver = m.u16(E - 0x1e);
    m.w16(0x00d24740, ver);
    if (ver >= 6) {
      if (!(at(R, E - 0x4ac, 0x009741e0, FS, 0x00d24744) & 0xff)) return fail();
    } else m.w16(0x00d24744, ver);
    if (m.u16(0x00d24740) >= 4) {
      if (!(at(R, E - 0x4ac, 0x009741a0, FS, CNT) & 0xff)) return fail();
    }
    at(R, E - 0x4ac, 0x007aff50, t, 1);
    const cnt = m.u8(CNT);
    if (m.u8(t + 0x14) !== cnt && cnt !== 0xff) { report(0xc210ec); return fail(); }
    at(R, E - 0x4ac, 0x009741a0, FS, TAG);
    while (m.u8(TAG) !== 0xff) {
      const tag = m.u8(TAG);
      if (tag === 9) {
        at(R, E - 0x4ac, 0x00974210, FS, ID);
        if (m.u16(0x00d24740) > 1) at(R, E - 0x4ac, 0x009741a0, FS, LVL);
      } else m.w8(LVL, 0);
      let bl = 0;
      m.w8(IX, 0);
      if (i8(m.u8(t + 0x14)) > 0) {
        do {
          const g = u32(vat(R, E - 0x4ac, ebp, 0x24, m.u32(IX)));
          const cl = m.u8(TAG);
          if (m.u8(g + 0x2d) === cl) {
            let hit = true;
            if (cl === 9) {
              const c = m.u32(g + 0xc);
              hit = c !== 0 && u32(vat(R, E - 0x4a8, c, 8)) === m.u32(ID);
            }
            if (hit) {
              at(R, E - 0x4ac, 0x007a6d40, g, 1);
              m.w8(m.u32(g + 0x28) + 6, m.u8(LVL));
              bl = 1;
            }
          }
          m.w8(IX, (m.u8(IX) + 1) & 0xff);
        } while (!bl && i8(m.u8(IX)) < i8(m.u8(t + 0x14)));
      }
      if (!bl) report(0xc210b8);
      at(R, E - 0x4ac, 0x009741a0, FS, TAG);
    }
    at(R, E - 0x4a8, 0x00975390, FS);
    if (!(at(R, E - 0x4ac, 0x007b0730, t, folder) & 0xff)) return fail();
    m.w8(t + 0x18, 1);
    vat(R, E - 0x4a8, folder, 0xc);
    at(R, E - 0x4a8, 0x00401170, FS);
    return 1;
  });

  const api = { PORTS: P, SPEC, def, releasePages, seh };
  if (node && module.exports) module.exports = api;
  else root.CMGameRulesGroups = api;
})(this);
