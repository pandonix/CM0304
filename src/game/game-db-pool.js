// W1-E: the database object pool and the table arrays (cm0304.exe 4.1.5).
//
// Database objects are not malloc'd one by one: 0071d440 hands out slots
// from one pool per slot size (docs/game-heap.md 2.1). The pool table is
// a .data pointer to an array indexed by size; each pool is a 0x28-byte
// object (+0x04 page list, +0x08 pages, +0x0c page list capacity, +0x10
// slots per page = 0x4000 / size, +0x14 slot size, +0x18 free slot list
// head, linked through slot +4, +0x1c free slots, +0x20 used slots). A new
// page is one operator-new of size * slots, threaded onto the free list in
// address order (0071d050) in front of whatever was free before.
//
// The tables keep their records in arrays: +4 the pointer block, +8 the
// count, +0xc the capacity (0073a6d0 grows by 0x32; 0079e770 to exactly
// the index + 1).
//
// Ports are (R, ecx, ...stack args) on the W1-D runtime (game-rt.js).
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const u32 = v => v >>> 0;

  const POOLS = 0x00d54da4, POOL_COUNT = 0x00d54da8;
  const VT_POOL = 0x00c0a680;               // T_STEP_ARRAY_PAEJ_0CA
  const NEW_HANDLER_THIS = 0x00eecc70;      // the ecx every caller of 00401050 here passes

  // 00401050: realloc that retries through the new handler (00973fe0)
  // while it fails for a non-zero size. The stand-in realloc never fails,
  // so the retry loop does not run (see the claims file).
  //
  // W1-Z4 (docs/game-heap.md 48): its entry pushes (ebx, esi, edi at E-4,
  // E-8, E-0xc) and the two it pushes for the realloc (n at E-0x10, p at
  // E-0x14) are written when the register shadow (R.regs, docs 37) knows
  // ebx: the callers that place this call at the original's esp (007e5dc0,
  // game-db-small.js) under a caller that knows ebx (007b0730's group
  // setups). Elsewhere the callers reach it by R.call at their own esp,
  // where frame writes would land in the caller's frame: nothing written.
  function reallocRetry(R, ecx, p, n) {
    if (regOf(R, 'ebx') !== null) {
      const m = R.m, E = R.sp;
      for (const [o, r] of [[4, 'ebx'], [8, 'esi'], [0xc, 'edi']]) if (regOf(R, r) !== null) m.w32(u32(E - o), regOf(R, r));
      m.w32(u32(E - 0x10), u32(n)); m.w32(u32(E - 0x14), u32(p));
      m.w32(u32(E - 0x18), 0x00401064);     // where realloc returns to: 008176b0 copies it with a later frame
    }
    const q = R.m.realloc(p, n);
    if (q === 0 && n !== 0) return R.call(0x00973fe0, ecx) /* never reached with the stand-in */;
    return q;
  }

  // the register shadow's value of r, or null when unknown
  function regOf(R, r) {
    const v = R.regs ? R.regs[r] : undefined;
    return v === undefined || v === null ? null : u32(v);
  }
  // this file's own calls of 00401050 are not placed at the original's esp:
  // they are made with the shadow cleared, so that it writes no frame
  function unplaced(R, f) {
    const old = R.regs;
    R.regs = null;
    try { return f(); } finally { R.regs = old; }
  }

  // 0071d050: pool ecx gets the page at `page`: its slots, in address order,
  // each marked in use = 1 with next = 0 and then linked, go in front of the
  // old free list (the last new slot points at the old head).
  function pageInit(R, pool, page) {
    const m = R.m;
    const old = m.u32(pool + 0x18);
    let link = u32(pool + 0x18);
    for (let i = 0; i < (m.i32(pool + 0x10)); i++) {
      let s = u32(Math.imul(m.u32(pool + 0x14), i) + page);
      if (s !== 0) { m.w32(s, 1); m.w32(s + 4, 0); }
      m.w32(link, s);
      link = u32(s + 4);
    }
    m.w32(link, old);
    m.w32(pool + 0x1c, u32(m.u32(pool + 0x1c) + m.u32(pool + 0x10)));
  }

  // 0071d320 (T_STEP_ARRAY_PAEJ_0CA vf1): append p to the pointer list at
  // ecx (+4 block, +8 count, +0xc capacity, grown by 0x20); the index.
  function listAdd(R, list, p) {
    const m = R.m;
    const cap = m.u32(list + 0xc);
    if (m.u32(list + 8) === cap) {
      const n = u32(cap + 0x20);
      m.w32(list + 0xc, n);
      m.w32(list + 4, unplaced(R, () => R.call(0x00401050, NEW_HANDLER_THIS, m.u32(list + 4), u32(n << 2))));
    }
    m.w32(u32(m.u32(list + 4) + 4 * m.u32(list + 8)), p);
    const k = u32(m.u32(list + 8) + 1);
    m.w32(list + 8, k);
    return u32(k - 1);
  }

  // 0071d440: a slot of `size` bytes (cdecl). The pool table grows to
  // size + 1 entries (new entries 0); a missing pool is made; an empty
  // free list gets a new page. 0 only if the page could not be had.
  function take(R, _ecx, size) {
    const m = R.m;
    size = u32(size);
    let n = m.i32(POOL_COUNT);
    if ((size | 0) >= n) {
      m.w32(POOLS, unplaced(R, () => R.call(0x00401050, NEW_HANDLER_THIS, m.u32(POOLS), u32(4 * size + 4))));
      for (n = m.i32(POOL_COUNT); n <= (size | 0); n++) m.w32(u32(m.u32(POOLS) + 4 * n), 0);
      m.w32(POOL_COUNT, u32(size + 1));
    }
    if (m.u32(u32(m.u32(POOLS) + 4 * size)) === 0) {
      let p = R.newMem(0x28);
      if (p !== 0) {
        m.w32(p + 4, 0); m.w32(p + 8, 0);
        m.w32(p, VT_POOL);
        m.w32(p + 0xc, 0);
      } else p = 0;
      m.w32(u32(m.u32(POOLS) + 4 * size), p);
      const q = m.u32(u32(m.u32(POOLS) + 4 * size));
      m.w32(q + 0x14, size);
      m.w32(q + 0x20, 0); m.w32(q + 0x18, 0); m.w32(q + 0x1c, 0); m.w32(q + 0x24, 0);
      m.w32(q + 0x10, Math.floor(0x4000 / size) >>> 0);
    }
    const pool = m.u32(u32(m.u32(POOLS) + 4 * size));
    if (m.u32(pool + 0x18) === 0) {
      const page = R.newMem(u32(Math.imul(m.u32(pool + 0x14), m.u32(pool + 0x10))));
      R.vcall(pool, 4, page);
      R.call(0x0071d050, pool, page);
    }
    const s = m.u32(pool + 0x18);
    if (s === 0) return 0;
    m.w32(pool + 0x18, m.u32(s + 4));
    m.w32(pool + 0x1c, u32(m.u32(pool + 0x1c) - 1));
    m.w32(pool + 0x20, u32(m.u32(pool + 0x20) + 1));
    return s;
  }

  // 0071d0b0 (DATABASE_RECORD vf3): the record's two ids, +8 then +4 (u32
  // each; failures ignored); the database's +0xa8 becomes at least id + 1.
  // Arguments: (stream, _, database, _, _, _); always 1.
  function recordRead(R, rec, stream, _a, db) {
    const m = R.m;
    R.call(0x00974210, stream, u32(rec + 8));
    R.call(0x00974210, stream, u32(rec + 4));
    const id = m.i32(rec + 4);
    if (!(m.i32(db + 0xa8) > id)) m.w32(db + 0xa8, u32(id + 1));
    return 1;
  }

  // 0079e770: array ecx slot i = p, growing the array to exactly i + 1
  // (new slots 0). When i is inside and `drop` is set, the slot's old
  // object goes first through the array's vf10 (+0x28). ebp and esi saved.
  function setAt(R, arr, p, i, drop) {
    const m = R.m, E = R.sp, regs = R.regs;
    i |= 0;
    if (i < m.i32(arr + 8)) {
      if (regs) [['ebp', 4], ['esi', 8]].forEach(([k, o]) => { if (regs[k] !== undefined && regs[k] !== null) m.w32(u32(E - o), regs[k]); });
      if (drop & 0xff) {
        const at = u32(m.u32(arr + 4) + 4 * i);
        m.w32(u32(E - 0xc), at); m.w32(u32(E - 0x10), 0x0079e793);
        R.sp = u32(E - 0x10); if (regs) R.regs = Object.assign({}, regs, { ebp: u32(i), esi: u32(arr) });
        try { R.vcall(arr, 0x28, at); } finally { R.sp = E; R.regs = regs; }
      }
      m.w32(u32(m.u32(arr + 4) + 4 * i), p);
      return;
    }
    const n = i + 1;
    const blk = unplaced(R, () => R.call(0x00401050, NEW_HANDLER_THIS, m.u32(arr + 4), u32(n * 4)));
    const old = m.i32(arr + 8);
    m.w32(arr + 4, blk);
    for (let k = old; k !== n; k++) m.w32(u32(blk + 4 * k), 0);
    m.w32(u32(m.u32(arr + 4) + 4 * i), p);
    m.w32(arr + 8, n);
  }

  // 0073a6d0 (table array vf3): set slot i (0079e770 when inside); past the
  // end the capacity grows in steps of 0x32 until it exceeds i, the new
  // part is zeroed, and the count becomes i + 1.
  function put(R, arr, p, i, drop) {
    const m = R.m;
    i |= 0;
    if (i < m.i32(arr + 8)) {               // (ebx, esi saved)
      const E = R.sp, regs = R.regs;
      if (regs) [['ebx', 4], ['esi', 8]].forEach(([k, o]) => { if (regs[k] !== undefined && regs[k] !== null) m.w32(u32(E - o), regs[k]); });
      [drop, i, p, 0x0073a6ef].forEach((v, k) => m.w32(u32(E - 0xc - 4 * k), v));
      R.sp = u32(E - 0x18); if (regs) R.regs = Object.assign({}, regs, { ebx: u32(i), esi: u32(arr) });
      try { R.call(0x0079e770, arr, p, i, drop); } finally { R.sp = E; R.regs = regs; }
      return;
    }
    if (i >= m.i32(arr + 0xc)) {
      let cap = m.i32(arr + 0xc);
      do cap = (cap + 0x32) | 0; while (i >= cap);
      m.w32(arr + 0xc, cap);
      const blk = unplaced(R, () => R.call(0x00401050, NEW_HANDLER_THIS, m.u32(arr + 4), u32(cap * 4)));
      const cnt = m.i32(arr + 8);
      m.w32(arr + 4, blk);
      for (let k = cnt; k !== cap; k++) m.w32(u32(blk + 4 * k), 0);
    }
    m.w32(u32(m.u32(arr + 4) + 4 * i), p);
    m.w32(arr + 8, u32(i + 1));
  }

  // 0073d8b0: delete the object a slot points at (its vf0 with 1: the
  // deleting destructor) and clear the slot.
  function dropSlot(R, _ecx, slot) {
    const m = R.m;
    const E = R.sp, regs = R.regs, o = m.u32(slot);
    if (regs && regs.esi !== undefined && regs.esi !== null) m.w32(u32(E - 4), regs.esi);
    if (o !== 0) {
      m.w32(u32(E - 8), 1); m.w32(u32(E - 0xc), 0x0073d8c1);
      R.sp = u32(E - 0xc);
      if (regs) R.regs = Object.assign({}, regs, { esi: u32(slot) });
      try { R.vcall(o, 0, 1); } finally { R.sp = E; R.regs = regs; }
      m.w32(slot, 0);
    }
  }

  const PORTS = {
    0x00401050: (R, c, p, n) => reallocRetry(R, c, p, n),
    0x0071d050: (R, c, page) => { pageInit(R, c, page); },
    0x0071d320: (R, c, p) => listAdd(R, c, p),
    0x0071d440: (R, c, size) => take(R, c, size),
    0x0071d0b0: (R, c, stream, a, db) => recordRead(R, c, stream, a, db),
    0x0079e770: (R, c, p, i, drop) => { setAt(R, c, p, i, drop); },
    0x0073a6d0: (R, c, p, i, drop) => { put(R, c, p, i, drop); },
    0x0073d8b0: (R, c, slot) => { dropSlot(R, c, slot); },
  };

  const api = { PORTS, take, pageInit, listAdd, recordRead, setAt, put, dropSlot, reallocRetry, POOLS, POOL_COUNT, VT_POOL };
  if (node && module.exports) module.exports = api;
  else root.CMGameDbPool = api;
})(this);
