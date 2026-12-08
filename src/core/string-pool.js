// The game's reference-counted STRING and the pools its text nodes come
// from (P3-E): the release side, which the selection code reaches through
// STRING arguments passed by value. Ported from cm0304.exe 4.1.5 (the
// target, plan D3) and compared with it (tools/match-oracle/groups_p3e.py).
//
// A STRING is three words: a vtable, a text node and a scratch buffer. A
// text node starts with a u16 reference count (0xffff: never released), a
// u16 pool index (0xffff: none), a u16 size at +6, the text at +8 and the
// pool's list links at +0xc (next) and +0x10 (where this node is linked
// from). The pools sit in a table at [0xd4bd1c]; released nodes go on the
// free list of the node pool at [0xd4bd20].
//
// The pools are told apart by the functions in their vtables, as the
// original calls them through the vtable. The CRT free() does nothing
// observable here (the oracle and the JS heap never reuse memory).
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const CRT = node ? require('./crt.js') : root.CMCrt;

  const POOLS = 0x00d4bd1c, NODES = 0x00d4bd20;
  const VT_LIVE = 0x00c45cd4, VT_DEAD = 0x00ab534c;   // STRING vtables while alive / once destroyed

  class Unported extends Error {}

  // vf18: give back `size` bytes of text at `buf`.
  const GIVE_BACK = {
    // a heap-backed pool: free the text, count it as free (+0x14) and not used (+0x18)
    0x009c5770: (m, pool, buf, size) => {
      CRT.free(m, buf);
      m.w32(pool + 0x14, m.i32(pool + 0x14) + size);
      m.w32(pool + 0x18, m.i32(pool + 0x18) - size);
    },
    // a pool that only counts what comes back (+0x28)
    0x009c55d0: (m, pool, buf, size) => { m.w32(pool + 0x28, m.i32(pool + 0x28) + size); },
    // a pool that keeps nothing
    0x0045fb70: () => {},
    // the small-text pool: the slot's in-use byte (2 before the text) is
    // cleared; count of slots and bytes returned
    0x009c65f0: (m, pool, buf, size) => {
      m.w8((buf - 2) >>> 0, 0);
      m.w32(pool + 0x501c, m.i32(pool + 0x501c) + 1);
      m.w32(pool + 0x5024, m.i32(pool + 0x5024) + size);
    },
    // a text block (P3-H's string-alloc.js, 009c62c0): counts the units as
    // freed and no longer in use; the text stays where it is. Loaded at call
    // time, as string-alloc.js itself requires this file.
    0x009c62c0: (m, pool, buf, size) => alloc().blockGiveBack(m, pool, buf, size),
  };
  const alloc = () => (node ? require('./string-alloc.js') : root.CMStringAlloc);

  // Take node n out of its pool's list (+0xc next, +0x10 the link that
  // points at n; the pool's +8 is the link when n is last).
  function unlink(m, pool, n) {
    const next = m.u32(n + 0xc);
    if (next !== 0) m.w32(next + 0x10, m.u32(n + 0x10));
    else m.w32(pool + 8, m.u32(n + 0x10));
    m.w32(m.u32(n + 0x10), m.u32(n + 0xc));
    m.w32(n + 0xc, 0);
    m.w32(n + 0x10, 0);
    m.w16(n + 2, 0xffff);
  }
  // vf20: forget node n.
  const FORGET = {
    0x009c5400: unlink,
    // block pools: the block header (0x10 before the text) drops n as its owner
    0x009c55e0: (m, pool, n) => {
      const h = (m.u32(n + 8) - 0x10) >>> 0;
      if (m.u32(h + 8) === n) m.w32(h + 8, 0);
      unlink(m, pool, n);
    },
  };

  function virtual(table, m, obj, slot, name) {
    const f = m.u32((m.u32(obj) + slot) >>> 0);
    const g = table[f];
    if (!g) throw new Unported(`${name}: pool method ${f.toString(16)} not ported`);
    return g;
  }

  // 009be530 (009afc80): put node n on the free list of the node pool fp
  // (head +0x18, free count +0x1c, nodes in use +0x20).
  function freeNode(m, fp, n) {
    m.w32(n, m.u32(fp + 0x18));
    m.w32(fp + 0x18, n);
    m.w32(fp + 0x1c, m.i32(fp + 0x1c) + 1);
    const used = (m.i32(fp + 0x20) - 1) | 0;
    m.w32(fp + 0x20, used);
    // the last node in use: 009be4e0 releases the pool's blocks. A match
    // holds hundreds of nodes, so this is not reached there.
    if (used === 0) throw new Unported('009be4e0: node pool emptied (not ported)');
  }

  // 0047f480 (0047f2f0): release text node n: its text back to its pool
  // and out of the pool's list; with bit 0 of `flags`, the node itself
  // onto the free list. Returns n.
  function releaseNode(m, n, flags) {
    const idx = m.u16(n + 2);
    if (idx !== 0xffff) {
      const pool = m.u32((m.u32(POOLS) + 4 * idx) >>> 0);
      virtual(GIVE_BACK, m, pool, 0x18, 'vf18')(m, pool, m.u32(n + 8), m.u16(n + 6));
      virtual(FORGET, m, pool, 0x20, 'vf20')(m, pool, n);
    }
    m.w32(n + 8, 0);
    if (flags & 1) freeNode(m, m.u32(NODES), n);
    return n;
  }

  // Drop one reference to text node n (counts of 0xffff stay).
  function dropRef(m, n) {
    const rc = m.u16(n);
    if (rc >= 0xffff) return;
    m.w16(n, rc - 1);
    if (((rc - 1) & 0xffff) === 0) releaseNode(m, n, 1);
  }

  // 0097acb0 (0096d990): the STRING destructor: free the scratch buffer,
  // then drop the text node.
  function destroy(m, s) {
    m.w32(s, VT_LIVE);
    const buf = m.u32(s + 8);
    if (buf !== 0) {
      CRT.free(m, buf);
      m.w32(s + 8, 0);
    }
    m.w32(s, VT_DEAD);
    dropRef(m, m.u32(s + 4));
  }

  // 00966470 (0095a150): takes a STRING by value (a debug hook whose body
  // is empty in the release build) and destroys its copy. The copy lives
  // in the caller's frame: only the node and the pools change.
  function dropByValue(m, vt, n, buf) {
    if (buf !== 0) CRT.free(m, buf);
    dropRef(m, n);
  }

  const api = { destroy, releaseNode, freeNode, dropRef, dropByValue, Unported, VT_LIVE, VT_DEAD };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMStringPool = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
