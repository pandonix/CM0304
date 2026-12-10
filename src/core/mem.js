// The match state lives in little-endian byte memory laid out exactly like
// the original's: heap objects (MATCH, MATCH_TEAM, MATCH_PLAYER, MATCH_BALL,
// RANDOM) and, where the engine uses them, the exe's own globals.
// Pointers are 32-bit addresses.
//
// Why: the engine is ported function by function, and the oracle runs the
// original function on the same bytes at the same addresses. Keeping the
// original layout means a port reads `*(int *)(p + 0xb58)` as
// `m.i32(p + 0xb58)`, and a comparison covers every field the function
// writes, including ones whose meaning is not known yet.
//
// Memory is a list of segments. The first is the heap; `addSegment` maps
// another range, such as the exe's .rdata/.data globals (4.1.5: 0x00ab5000 up; 4.1.0: 0x00aa5000).
// The heap allocator is a bump allocator with 16-byte alignment. The
// oracle's stand-in for the CRT allocator follows the same rule, so both
// sides hand out the same addresses.
//
// Views: ports overlay a stack frame or a few locals with
// `Object.create(m)` plus own u8/w32/... functions. Such a view must
// still allocate from the one heap the memory has, as the original has a
// single CRT heap. So the allocator state (the heap end `brk` and the
// block sizes) lives in one `arena` object the root Mem owns; `brk` and
// `sizes` are accessors over it, so reading or assigning either through
// any view, or a view of a view, reaches the same state. The byte access
// functions do not touch the arena, so they pay nothing for this.
(function (root) {
  'use strict';

  class Segment {
    constructor(base, bytes) {
      this.base = base >>> 0;
      this.bytes = bytes;
      this.end = this.base + bytes.length;
      this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    }
  }

  class Mem {
    constructor(base, size) {
      this.heap = new Segment(base, new Uint8Array(size));
      this.segments = [this.heap];
      this.base = this.heap.base;
      this.bytes = this.heap.bytes;
      this.arena = { brk: this.base, sizes: new Map() };
      this.hooks = {};
    }
    get brk() { return this.arena.brk; }
    set brk(v) { this.arena.brk = v; }
    get sizes() { return this.arena.sizes; }
    set sizes(v) { this.arena.sizes = v; }
    // A heap whose first bytes are `bytes` (allocation continues after them),
    // with `slack` free bytes for allocations made while running.
    static from(base, bytes, slack = 0) {
      const m = new Mem(base, bytes.length + slack);
      m.bytes.set(bytes);
      m.brk = m.base + bytes.length;
      return m;
    }
    addSegment(base, bytes) {
      const s = new Segment(base, bytes);
      this.segments.push(s);
      return s;
    }
    seg(addr, n) {
      addr >>>= 0;
      const h = this.heap;
      if (addr >= h.base && addr + n <= h.end) return h;
      for (let i = 1; i < this.segments.length; i++) {
        const s = this.segments[i];
        if (addr >= s.base && addr + n <= s.end) return s;
      }
      throw new RangeError('memory access out of range: 0x' + addr.toString(16));
    }
    off(addr, n) {
      return (addr >>> 0) - this.seg(addr, n).base;
    }

    // -- allocator (mirrors tools/match-oracle/machine.py alloc) -------------
    malloc(size) {
      const a = this.arena;
      const addr = a.brk;
      const step = (Math.max(size, 1) + 15) & ~15;
      if (addr + step > this.heap.end) throw new RangeError('heap exhausted');
      a.brk = addr + step;
      a.sizes.set(addr, size);
      return addr;
    }
    alloc(size) { return this.malloc(size); }
    realloc(p, size) {
      if (p === 0) return this.malloc(size);
      const q = this.malloc(size);
      const k = Math.min(this.arena.sizes.get(p >>> 0) || 0, size);
      if (k) this.copy(q, p, k);
      return q;
    }
    free() {}
    // memmove: correct for overlapping ranges.
    copy(dst, src, n) {
      const tmp = new Uint8Array(n);
      for (let i = 0; i < n; i++) tmp[i] = this.u8(src + i);
      for (let i = 0; i < n; i++) this.w8(dst + i, tmp[i]);
    }

    // -- access ---------------------------------------------------------------
    u8(a) { const s = this.seg(a, 1); return s.bytes[(a >>> 0) - s.base]; }
    i8(a) { return (this.u8(a) << 24) >> 24; }
    u16(a) { const s = this.seg(a, 2); return s.view.getUint16((a >>> 0) - s.base, true); }
    i16(a) { const s = this.seg(a, 2); return s.view.getInt16((a >>> 0) - s.base, true); }
    u32(a) { const s = this.seg(a, 4); return s.view.getUint32((a >>> 0) - s.base, true); }
    i32(a) { const s = this.seg(a, 4); return s.view.getInt32((a >>> 0) - s.base, true); }
    w8(a, v) { const s = this.seg(a, 1); s.bytes[(a >>> 0) - s.base] = v; }
    w16(a, v) { const s = this.seg(a, 2); s.view.setUint16((a >>> 0) - s.base, v & 0xffff, true); }
    w32(a, v) { const s = this.seg(a, 4); s.view.setUint32((a >>> 0) - s.base, v >>> 0, true); }
    // Fill n bytes (rep stosd / memset in the original).
    fill(a, n, v = 0) {
      for (let i = 0; i < n; i++) this.w8(a + i, v);
    }
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { Mem };
  else root.CMMem = { Mem };
})(this);
