// The game's reference-counted STRING, allocation side (P3-H): the
// constructor from a char string, the text node it gets, and the text
// pools behind the node. Ported from cm0304.exe 4.1.5 (the target, plan D3)
// and compared with it (tools/match-oracle/groups_p3h.py). The release side
// is src/core/string-pool.js (P3-E); node and pool layouts are described
// there.
//
// 4.1.5 keeps STRING text as UTF-16 code units (4.1.0: bytes); the
// constructor widens each byte of its char argument to one unit.
//
// Pools, all reached through [0xd4bd1c] (index = node +2) and the two
// globals the allocator picks from:
//   [0xd4bd14] the small-text pool: 5 slots of 0x800 units at +0x12 +
//              k * 0x1002, each with an in-use byte 2 before the text; +0x501c
//              free slots. When the last slot is taken, its tidy method
//              (vf8) moves the oldest node to the pool at +0x5028.
//   [0xd4bd18] the heap pool: one malloc per text (more than 0x800 units).
//   block managers (+0x10 current block, +0x14 blocks, +0x18 blocks before
//              compaction is tried, +0x1c most blocks, +0x20 units per
//              block, +0x24 the pool a full block empties into) and their
//              blocks (+0x1c start, +0x20 end, +0x24 the full mark, 0x1000
//              bytes before the end, +0x28 cursor, +0x2c units, +0x30 next
//              block in the manager's ring, +0x34 where it empties into).
// Methods are found the way the original calls them, through the vtable,
// and are told apart by the function in the slot.
//
// Memory comes from the CRT malloc / realloc (src/core/crt.js), so the
// allocations land where the original's do as long as their order matches.
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const CRT = node ? require('./crt.js') : root.CMCrt;
  const SP = node ? require('./string-pool.js') : root.CMStringPool;
  const { Unported } = SP;

  const SMALL = 0x00d4bd14, LARGE = 0x00d4bd18, POOLS = 0x00d4bd1c, NODES = 0x00d4bd20;
  const POOL_COUNT = 0x00f8e6ac;            // u16: entries in the pool table
  const EMPTY = 0x00eedc64;                 // the shared empty text node
  const DASH = 0x00eedc54;                  // the STRING a "-" argument shares
  const VT_STRING = 0x00c45cd4, VT_POOL_BASE = 0x00c4c85c, VT_BLOCK = 0x00c4ca14;
  const VT_NODE_POOL = 0x00aebda4;

  const u32 = v => v >>> 0;
  const vcall = (table, m, obj, slot, name) => {
    const f = m.u32(u32(m.u32(obj) + slot));
    const g = table[f];
    if (!g) throw new Unported(`${name}: method ${f.toString(16)} not ported`);
    return g;
  };

  // -- copies ------------------------------------------------------------
  // 0047a710: n UTF-16 units from src to dst, as memmove (backwards when
  // dst is above src).
  function copyUnits(m, dst, src, n) {
    dst = u32(dst); src = u32(src); n |= 0;
    if (dst <= src) {
      for (let i = 0; i < n; i++) m.w16(u32(dst + 2 * i), m.u16(u32(src + 2 * i)));
    } else {
      for (let i = n - 1; i >= 0; i--) m.w16(u32(dst + 2 * i), m.u16(u32(src + 2 * i)));
    }
  }
  // 009797b0: n bytes from src widened into units at dst (backwards when
  // dst is above src).
  function widen(m, dst, src, n) {
    dst = u32(dst); src = u32(src); n |= 0;
    if (dst <= src) {
      for (let i = 0; i < n; i++) m.w16(u32(dst + 2 * i), m.u8(u32(src + i)));
    } else {
      for (let i = n - 1; i >= 0; i--) m.w16(u32(dst + 2 * i), m.u8(u32(src + i)));
    }
  }

  // -- reference counts --------------------------------------------------
  function addRef(m, n) {
    const rc = m.u16(n);
    if (rc < 0xffff) m.w16(n, rc + 1);
  }

  // -- pool registration -------------------------------------------------
  // 009c5710: the base part of a pool: empty node list (+4 head, +8 the
  // link to fill next), unlocked (+0xc), appended to the pool table with
  // its index at +0xe.
  function poolBase(m, p) {
    m.w32(p, VT_POOL_BASE);
    m.w32(p + 4, 0);
    m.w32(p + 8, p + 4);
    m.w8(p + 0xc, 0);
    const k = m.u16(POOL_COUNT);
    const table = reallocOr(m, m.u32(POOLS), 4 * k + 4);
    m.w32(POOLS, table);
    m.w32(u32(table + 4 * m.u16(POOL_COUNT)), p);
    m.w16(p + 0xe, m.u16(POOL_COUNT));
    m.w16(POOL_COUNT, m.u16(POOL_COUNT) + 1);
    return p;
  }
  // 00401050: realloc, retried through the new-handler while it fails (the
  // CRT here never fails).
  function reallocOr(m, p, n) {
    return CRT.realloc(m, p, n);
  }

  // 009c6220: a block of `units` text units that empties into `next`.
  function newBlock(m, b, next, units) {
    poolBase(m, b);
    m.w32(b + 0x34, next);
    m.w32(b, VT_BLOCK);
    m.w32(b + 0x30, 0);
    m.w32(b + 0x2c, units);
    const buf = CRT.malloc(m, u32(2 * units));
    const end = u32(buf + 2 * m.u32(b + 0x2c));
    m.w32(b + 0x20, end);
    m.w32(b + 0x24, u32(end - 0x1000));
    m.w32(b + 0x10, 0);
    m.w32(b + 0x14, 0);
    m.w32(b + 0x18, 0);
    m.w32(b + 0x1c, buf);
    m.w32(b + 0x28, buf);
    return b;
  }
  // A new block (malloc 0x38) put in manager p's ring after the current one.
  function addBlock(m, p) {
    const b = newBlock(m, CRT.malloc(m, 0x38), m.u32(p + 0x24), m.u32(p + 0x20));
    if (m.u32(p + 0x14) === 0) {
      m.w32(p + 0x10, b);
      m.w32(b + 0x30, b);
    } else {
      m.w32(b + 0x30, m.u32(m.u32(p + 0x10) + 0x30));
      m.w32(m.u32(p + 0x10) + 0x30, b);
    }
    return b;
  }

  // -- vf10: take `size` units for a node's text, copying `count` units of
  // src; *pText and *pSize get the text and its size. Returns the pool the
  // node is then linked into.
  const ALLOC = {
    // 009c6560: the small-text pool takes its first free slot (the scan
    // has no bound: the free count says one is there)
    0x009c6560: (m, p, size, src, count, pText, pSize) => {
      let slot = p;
      while (m.u8(slot + 0x10) !== 0) slot = u32(slot + 0x1002);
      m.w8(slot + 0x10, 1);
      m.w32(p + 0x501c, m.i32(p + 0x501c) - 1);
      m.w32(pText, slot + 0x12);
      m.w16(pSize, 0x800);
      const t = m.u32(pText);
      copyUnits(m, t, src, count);
      m.w16(u32(t + 2 * count), 0);
      m.w32(p + 0x5020, m.i32(p + 0x5020) + m.u16(pSize));
      return p;
    },
    // 009c5f40: the heap pool mallocs each text (counts at +0x10, +0x18)
    0x009c5f40: (m, p, size, src, count, pText, pSize) => {
      m.w32(pText, CRT.malloc(m, u32(2 * size)));
      m.w16(pSize, size);
      const t = m.u32(pText);
      copyUnits(m, t, src, count);
      m.w16(u32(t + 2 * count), 0);
      m.w32(p + 0x10, m.i32(p + 0x10) + m.u16(pSize));
      m.w32(p + 0x18, m.i32(p + 0x18) + m.u16(pSize));
      return p;
    },
    // 009c6410: a block manager hands the request to its current block,
    // making the first block when it has none
    0x009c6410: (m, p, ...a) => {
      if (m.u32(p + 0x10) === 0) {
        addBlock(m, p);
        m.w32(p + 0x14, m.i32(p + 0x14) + 1);
      }
      const b = m.u32(p + 0x10);
      return vcall(ALLOC, m, b, 0x10, 'vf10')(m, b, ...a);
    },
    // 009c68a0: the shared-text pools (1 and 5) keep one copy of each text
    // (the size asked for is not used): the node points at the entry's text
    0x009c68a0: (m, p, size, src, count, pText, pSize) => {
      const e = intern(m, p, src, count);
      m.w32(pText, u32(e + 0x10));
      m.w16(pSize, count + 1);
      return p;
    },
    // 009c63a0: a block bumps its cursor by the whole size (counts at
    // +0x10 and +0x18)
    0x009c63a0: (m, b, size, src, count, pText, pSize) => {
      m.w32(pText, m.u32(b + 0x28));
      m.w16(pSize, size);
      const t = m.u32(pText);
      copyUnits(m, t, src, count);
      m.w16(u32(t + 2 * count), 0);
      m.w32(b + 0x28, u32(m.u32(b + 0x28) + 2 * size));
      m.w32(b + 0x10, m.i32(b + 0x10) + m.u16(pSize));
      m.w32(b + 0x18, m.i32(b + 0x18) + m.u16(pSize));
      return b;
    },
  };

  // -- the shared-text pools: a hash table of 0x2000 chains at +0x10, the
  // entries (hash, next, two words, text) in 0x8000-byte arena blocks
  // (+0x14 newest block, +0x18 its start, +0x1c its end, +0x20 next free);
  // +0x24 units asked for, +0x2c units stored.
  // 00979f90: n bytes (rounded up to 4) from the arena.
  function arena(m, p, n) {
    const n4 = u32((n + 3) & ~3);
    if (u32(m.u32(p + 0x20) + n4) > m.u32(p + 0x1c)) {
      const blk = CRT.malloc(m, 0x8004);
      m.w32(p + 0x18, blk + 4);
      m.w32(p + 0x20, blk + 4);
      m.w32(p + 0x1c, blk + 0x8004);
      m.w32(blk, m.u32(p + 0x14));
      m.w32(p + 0x14, blk);
    }
    const at = m.u32(p + 0x20);
    m.w32(p + 0x20, u32(at + n4));
    return at;
  }
  // 0097a6f0: the entry holding the `len` units at src (and the unit after
  // them), made when there is none.
  function intern(m, p, src, len) {
    len |= 0;
    m.w32(p + 0x24, m.u32(p + 0x24) + len + 1);
    let h = 0;
    for (let i = 0; i < len; i++) h = u32((((h >>> 26) & 0x1f) | (h << 5)) ^ m.u16(u32(src + 2 * i)));
    let at = u32(m.u32(p + 0x10) + 4 * (h & 0x1fff));
    while (m.u32(at) !== 0) {
      const e = m.u32(at);
      if (m.u32(e) === h) {
        let k = 0;
        while (k < len + 1 && m.u16(u32(e + 0x10 + 2 * k)) === m.u16(u32(src + 2 * k))) k++;
        if (k >= len + 1) return e;
      }
      at = u32(e + 4);
    }
    const e = arena(m, p, u32(2 * len + 0x12));
    m.w32(e, h);
    m.w32(e + 4, m.u32(at));
    m.w32(e + 8, 0);
    m.w32(e + 0xc, 0);
    m.w32(at, e);
    copyUnits(m, e + 0x10, src, len);
    m.w16(u32(e + 0x10 + 2 * len), 0);
    m.w32(p + 0x2c, m.u32(p + 0x2c) + len + 1);
    return e;
  }

  // -- vf24: link node n at the end of pool p's list, with p's index.
  function link(m, p, n) {
    const at = m.u32(p + 8);
    m.w32(at, n);
    m.w32(n + 0x10, m.u32(p + 8));
    m.w32(p + 8, n + 0xc);
    m.w32(n + 0xc, 0);
    m.w16(n + 2, m.u16(p + 0xe));
  }
  const LINK = {
    0x009c5440: link,
    // 009c5630: the shared-text pools also make n the entry's owner (+8 of
    // the entry, 0x10 before the text) when it has none
    0x009c5630: (m, p, n) => {
      link(m, p, n);
      const e = u32(m.u32(n + 8) - 0x10);
      if (m.u32(e + 8) === 0) m.w32(e + 8, n);
    },
  };

  // -- vf1c: node n keeps its text in place.
  const KEEP = {
    0x00874dc0: () => {},
    // 009c6530: the small-text pool moves n to the end of its list
    0x009c6530: (m, p, n) => {
      const next = m.u32(n + 0xc);
      if (next === 0) return;
      m.w32(next + 0x10, m.u32(n + 0x10));
      m.w32(m.u32(n + 0x10), m.u32(n + 0xc));
      vcall(LINK, m, p, 0x24, 'vf24')(m, p, n);
    },
  };

  // -- vf4 of a block: past its full mark (009c62b0).
  function blockFull(m, b) {
    return m.u32(b + 0x24) < m.u32(b + 0x28);
  }
  const FULL = { 0x009c62b0: blockFull };

  // -- vf0c of a block: compact the texts of its nodes, in list order, to
  // the start of the block (009c6340). The counts stay as they were.
  function compact(m, b) {
    m.w32(b + 0x28, m.u32(b + 0x1c));
    for (let n = m.u32(b + 4); n !== 0; n = m.u32(n + 0xc)) {
      const at = m.u32(b + 0x28);
      if (m.u32(n + 8) > at) {
        const len = m.u16(n + 4);
        copyUnits(m, at, m.u32(n + 8), len);
        m.w16(u32(at + 2 * len), 0);
        m.w32(n + 8, m.u32(b + 0x28));
      }
      m.w32(b + 0x28, u32(m.u32(b + 0x28) + 2 * m.u16(n + 6)));
    }
  }
  const COMPACT = { 0x009c6340: compact };

  // -- vf8: tidy up after an allocation.
  const TIDY = {
    0x009c58d0: () => {},
    // 009c68d0: the small-text pool, with no slot left, moves its oldest
    // node to the overflow pool (+0x5028) and lets that one tidy up
    0x009c68d0: (m, p) => {
      if (m.u32(p + 0x501c) !== 0) return;
      const h = m.u32(p + 4), to = m.u32(p + 0x5028);
      const part = m.u32(u32(m.u32(to) + 0x10)) === 0x009c6410 ? m.u32(to + 0x10) : 0;
      // what the move leaves on the original's stack (game-db-link.js tidyAt)
      api.moved = part === 0 ? null : { node: h, next: to, len: m.u16(h + 4), cap: m.u16(h + 6), text: m.u32(h + 8), part, to: m.u32(part + 0x28) };
      moveNode(m, h, to, m.u16(h + 4) + 1);
      const o = m.u32(p + 0x5028);
      vcall(TIDY, m, o, 8, 'vf8')(m, o);
    },
    // 009c60e0: a block manager whose current block is full compacts the
    // most wasteful block, or moves on to the next block in the ring
    // (emptying it first when it is full too), or adds a block
    0x009c60e0: (m, p) => {
      const cur = m.u32(p + 0x10);
      if (!vcall(FULL, m, cur, 4, 'vf4')(m, cur)) return;
      if (m.i32(p + 0x14) > m.i32(p + 0x18)) {
        let sum = 0, best = 0, bb = 0;
        const first = m.u32(p + 0x10);
        let c = first;
        do {
          const waste = (m.i32(c + 0x2c) - m.i32(c + 0x10) + m.i32(c + 0x14)) | 0;
          sum = (sum + waste) | 0;
          if (waste > best) { best = waste; bb = c; }
          c = m.u32(c + 0x30);
        } while (c !== first);
        const units = m.i32(p + 0x20);
        const quarter = (units / 4) | 0;
        if (best > quarter || (best > 0x800 && sum > ((units + units) | 0))) {
          vcall(COMPACT, m, bb, 0xc, 'vf0c')(m, bb);
          m.w32(p + 0x10, bb);
          return;
        }
      }
      if (m.i32(p + 0x14) >= m.i32(p + 0x1c) && m.u32(p + 0x24) !== 0) {
        const next = m.u32(m.u32(p + 0x10) + 0x30);
        if (vcall(FULL, m, next, 4, 'vf4')(m, next)) vcall(TIDY, m, next, 8, 'vf8')(m, next);
        m.w32(p + 0x10, next);
        return;
      }
      const b = addBlock(m, p);
      m.w32(p + 0x14, m.i32(p + 0x14) + 1);
      m.w32(p + 0x10, b);
    },
    // 009c6690: a block past its full mark moves all its nodes to the pool
    // at +0x34 (which tidies up after each) and starts over
    0x009c6690: (m, b) => {
      if (m.u32(b + 0x28) <= m.u32(b + 0x24)) return;
      while (m.u32(b + 4) !== 0) {
        const h = m.u32(b + 4);
        moveNode(m, h, m.u32(b + 0x34), m.u16(h + 4) + 1);
        const o = m.u32(b + 0x34);
        vcall(TIDY, m, o, 8, 'vf8')(m, o);
      }
      m.w32(b + 0x28, m.u32(b + 0x1c));
    },
  };

  // -- vf18 of a block (009c62c0): `size` units back (+0x14 freed, +0x18
  // in use). Not in string-pool.js's table: a STRING whose text was moved
  // into a block cannot be released by that port yet.
  function blockGiveBack(m, b, buf, size) {
    m.w32(b + 0x14, m.i32(b + 0x14) + size);
    m.w32(b + 0x18, m.i32(b + 0x18) - size);
  }

  // vf18 and vf20 as 0047b040 calls them. string-pool.js has the same
  // methods for the release path but does not export its tables, so they
  // are repeated here (same behaviour, checked by both streams' fixtures).
  const GIVE_BACK = {
    0x009c5770: (m, p, buf, size) => {
      CRT.free(m, buf);
      m.w32(p + 0x14, m.i32(p + 0x14) + size);
      m.w32(p + 0x18, m.i32(p + 0x18) - size);
    },
    0x009c55d0: (m, p, buf, size) => { m.w32(p + 0x28, m.i32(p + 0x28) + size); },
    0x0045fb70: () => {},
    0x009c65f0: (m, p, buf, size) => {
      m.w8(u32(buf - 2), 0);
      m.w32(p + 0x501c, m.i32(p + 0x501c) + 1);
      m.w32(p + 0x5024, m.i32(p + 0x5024) + size);
    },
    0x009c62c0: blockGiveBack,
  };
  function unlink(m, p, n) {
    const next = m.u32(n + 0xc);
    if (next !== 0) m.w32(next + 0x10, m.u32(n + 0x10));
    else m.w32(p + 8, m.u32(n + 0x10));
    m.w32(m.u32(n + 0x10), m.u32(n + 0xc));
    m.w32(n + 0xc, 0);
    m.w32(n + 0x10, 0);
    m.w16(n + 2, 0xffff);
  }
  const FORGET = {
    0x009c5400: unlink,
    0x009c55e0: (m, p, n) => {
      const h = u32(m.u32(n + 8) - 0x10);
      if (m.u32(h + 8) === n) m.w32(h + 8, 0);
      unlink(m, p, n);
    },
  };

  // -- text nodes ----------------------------------------------------------
  // 0047b040: move node n's text to pool `to` with room for `size` units:
  // out of its pool's list, copied into the new pool, linked there, and
  // the old text given back.
  function moveNode(m, n, to, size) {
    const from = m.u32(u32(m.u32(POOLS) + 4 * m.u16(n + 2)));
    const oldSize = m.u16(n + 6), oldText = m.u32(n + 8);
    vcall(FORGET, m, from, 0x20, 'vf20')(m, from, n);
    const x = vcall(ALLOC, m, to, 0x10, 'vf10')(m, to, size, oldText, m.u16(n + 4), n + 8, n + 6);
    vcall(LINK, m, x, 0x24, 'vf24')(m, x, n);
    vcall(GIVE_BACK, m, from, 0x18, 'vf18')(m, from, oldText, oldSize);
  }

  // 0047aff0: node n gets fresh text of `size` units holding `count` units
  // of src (the small pool up to 0x800 units, else the heap pool); one
  // reference.
  function initNode(m, n, src, count, size) {
    const p = (size | 0) <= 0x800 ? m.u32(SMALL) : m.u32(LARGE);
    const x = vcall(ALLOC, m, p, 0x10, 'vf10')(m, p, size, src, count, n + 8, n + 6);
    vcall(LINK, m, x, 0x24, 'vf24')(m, x, n);
    m.w16(n + 4, count);
    m.w16(n, 1);
    return n;
  }

  // 009be430: a node pool of `per` nodes per block, `size` bytes each, empty.
  function nodePoolInit(m, fp, per, size) {
    m.w32(fp + 0x10, per);
    m.w32(fp + 0x14, size);
    m.w32(fp + 0x20, 0);
    m.w32(fp + 0x18, 0);
    m.w32(fp + 0x1c, 0);
  }
  // 00480ac0: the node pool object (0x400 nodes of 0x14 bytes per block).
  function nodePoolNew(m, fp) {
    m.w32(fp + 4, 0);
    m.w32(fp + 8, 0);
    m.w32(fp, VT_NODE_POOL);
    m.w32(fp + 0xc, 0);
    nodePoolInit(m, fp, 0x400, 0x14);
    return fp;
  }
  // 0071d320: append block blk to the node pool's block array (+4 array,
  // +8 count, +0xc room, grown by 0x20). Returns its index.
  function addNodeBlock(m, fp, blk) {
    if (m.u32(fp + 8) === m.u32(fp + 0xc)) {
      const room = u32(m.u32(fp + 0xc) + 0x20);
      m.w32(fp + 0xc, room);
      m.w32(fp + 4, reallocOr(m, m.u32(fp + 4), u32(room << 2)));
    }
    m.w32(u32(m.u32(fp + 4) + 4 * m.u32(fp + 8)), blk);
    const k = u32(m.u32(fp + 8) + 1);
    m.w32(fp + 8, k);
    return u32(k - 1);
  }
  const NODE_BLOCK = { 0x0071d320: addNodeBlock };
  // 009be450: thread block blk's nodes onto the free list, ahead of the
  // nodes already there.
  function threadBlock(m, fp, blk) {
    const old = m.u32(fp + 0x18);
    let at = fp + 0x18;
    for (let i = 0; i < m.i32(fp + 0x10); i++) {
      const e = u32(Math.imul(m.u32(fp + 0x14), i) + blk);
      m.w32(at, e);
      at = e;
    }
    m.w32(at, old);
    m.w32(fp + 0x1c, m.i32(fp + 0x1c) + m.i32(fp + 0x10));
  }
  // 009be490: take a node off the free list, adding a block of nodes when
  // it is empty. 0 when there is still none.
  function takeNode(m, fp) {
    if (m.u32(fp + 0x18) === 0) {
      const blk = CRT.malloc(m, u32(Math.imul(m.i32(fp + 0x14), m.i32(fp + 0x10))));
      vcall(NODE_BLOCK, m, fp, 4, 'vf4')(m, fp, blk);
      threadBlock(m, fp, blk);
    }
    const n = m.u32(fp + 0x18);
    if (n === 0) return 0;
    m.w32(fp + 0x18, m.u32(n));
    m.w32(fp + 0x1c, m.i32(fp + 0x1c) - 1);
    m.w32(fp + 0x20, m.i32(fp + 0x20) + 1);
    return n;
  }
  // 00480da0: a new text node (the node pool is made on first use).
  function newNode(m) {
    let fp = m.u32(NODES);
    if (fp === 0) {
      fp = nodePoolNew(m, CRT.malloc(m, 0x24));
      m.w32(NODES, fp);
    }
    return takeNode(m, fp);
  }

  // 004b1710: a node of n units the caller may write, for node `n0`: n0
  // itself when only the caller holds it (kept in place when n + 1 units
  // fit and its pool is not locked, else moved to fresh text), otherwise a
  // new node with the first min(length, n) units, n0 losing a reference.
  function writable(m, n0, n) {
    n |= 0;
    const len = m.u16(n0 + 4);
    const keep = len <= n ? len : n;
    const want = (n + 1) | 0;
    if (m.u16(n0) === 1) {
      const p = m.u32(u32(m.u32(POOLS) + 4 * m.u16(n0 + 2)));
      if (want <= m.u16(n0 + 6) && m.u8(p + 0xc) === 0) {
        vcall(KEEP, m, p, 0x1c, 'vf1c')(m, p, n0);
        return n0;
      }
      moveNode(m, n0, want <= 0x800 ? m.u32(SMALL) : m.u32(LARGE), want);
      return n0;
    }
    let nn = newNode(m);
    if (nn !== 0) nn = initNode(m, nn, m.u32(n0 + 8), keep, want);
    SP.dropRef(m, n0);
    return nn;
  }

  // 0097b4b0: node n0 set to the `len` bytes at src (widened). Returns the
  // node that holds them (the shared empty node for none). A source inside
  // n0's own text is copied unit for unit (the original's path for that).
  function setChars(m, n0, src, len) {
    len |= 0;
    if (len === 0) {
      addRef(m, m.u32(EMPTY));
      SP.dropRef(m, n0);
      return m.u32(EMPTY);
    }
    const d = (u32(src - m.u32(n0 + 8)) | 0) >> 1;
    if (u32(d) < m.u16(n0 + 6)) {
      const nn = writable(m, n0, m.u16(n0 + 4));
      const t = m.u32(n0 + 8);
      copyUnits(m, t, u32(t + 2 * d), len);
      m.w16(u32(t + 2 * len), 0);
      m.w16(n0 + 4, len);
      return nn;
    }
    const nn = writable(m, n0, len);
    const t = m.u32(nn + 8);
    widen(m, t, src, len);
    m.w16(u32(t + 2 * len), 0);
    m.w16(nn + 4, len);
    return nn;
  }

  // 0097ab00: STRING s takes the text of STRING src (src 0: none).
  function assign(m, s, src) {
    const from = src === 0 ? 0 : u32(src + 4);
    const at = u32(s + 4);
    if (from === at) return s;
    SP.dropRef(m, m.u32(at));
    const n = m.u32(from);
    m.w32(at, n);
    addRef(m, n);
    return s;
  }

  // 0097cbb0: STRING s set from the char string at text. "-" alone shares
  // the text of the STRING at 0xeedc54 (unless s is that STRING).
  function setText(m, s, text) {
    const c0 = m.u8(text);
    if (c0 === 0x2d && m.u8(text + 1) === 0 && s !== DASH) {
      assign(m, s, DASH);
      return;
    }
    let len = 0;
    if (c0 !== 0) while (m.u8(u32(text + len + 1)) !== 0) len++;
    if (c0 !== 0) len++;
    const nn = setChars(m, m.u32(s + 4), text, len);
    const p = m.u32(SMALL);
    vcall(TIDY, m, p, 8, 'vf8')(m, p);
    m.w32(s + 4, nn);
  }

  // 0097abc0: the node slot at `at` takes the shared empty node. The pools
  // and the empty node are made on first use (009c6b20), long before a match.
  // (W1-C: src/game/game-text.js ports 009c6b20 and sets api.stringSetup;
  // without it, as in the match engine, a world without the pools throws.)
  function initEmpty(m, at) {
    if (m.u32(EMPTY) === 0) {
      if (!api.stringSetup) throw new Unported('009c6b20: STRING pools not made yet (not ported)');
      api.stringSetup(m);
    }
    addRef(m, m.u32(EMPTY));
    m.w32(at, m.u32(EMPTY));
    return at;
  }

  // 0097cd70: construct STRING s from the char string at text.
  function construct(m, s, text) {
    initEmpty(m, s + 4);
    m.w32(s, VT_STRING);
    m.w32(s + 8, 0);
    setText(m, s, text);
    return s;
  }

  const api = {
    construct, initEmpty, setText, assign, setChars, writable, newNode, takeNode, threadBlock,
    addNodeBlock, nodePoolNew, nodePoolInit, initNode, moveNode, poolBase, reallocOr, newBlock,
    copyUnits, widen, link, arena, intern, blockFull, compact, blockGiveBack,
    ALLOC, LINK, KEEP, TIDY, FULL, COMPACT, GIVE_BACK, FORGET, unlink,
    stringSetup: null,
    moved: null,                                       // the last text node moved to the overflow pool
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMStringAlloc = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
