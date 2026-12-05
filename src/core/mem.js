// The match state lives in one little-endian byte heap laid out exactly like
// the original's heap objects (MATCH, MATCH_TEAM, MATCH_PLAYER, MATCH_BALL,
// RANDOM). Pointers are 32-bit addresses into this heap.
//
// Why: the engine is ported function by function, and the oracle runs the
// original function on the same bytes at the same addresses. Keeping the
// original layout means a port reads `*(int *)(p + 0xb58)` as
// `m.i32(p + 0xb58)`, and a comparison covers every field the function
// writes, including ones whose meaning is not known yet.
(function (root) {
  'use strict';

  class Mem {
    constructor(base, size) {
      this.base = base >>> 0;
      this.bytes = new Uint8Array(size);
      this.view = new DataView(this.bytes.buffer);
      this.brk = this.base;
      this.hooks = {};
    }
    static from(base, bytes) {
      const m = new Mem(base, bytes.length);
      m.bytes.set(bytes);
      m.brk = m.base + bytes.length;
      return m;
    }
    off(addr, n) {
      const o = (addr >>> 0) - this.base;
      if (o < 0 || o + n > this.bytes.length) {
        throw new RangeError('heap access out of range: 0x' + (addr >>> 0).toString(16));
      }
      return o;
    }
    alloc(size) {
      const addr = this.brk;
      this.brk = this.base + ((this.brk - this.base + size + 15) & ~15);
      if (this.brk - this.base > this.bytes.length) throw new RangeError('heap exhausted');
      return addr;
    }
    u8(a) { return this.bytes[this.off(a, 1)]; }
    i8(a) { return (this.bytes[this.off(a, 1)] << 24) >> 24; }
    u16(a) { return this.view.getUint16(this.off(a, 2), true); }
    i16(a) { return this.view.getInt16(this.off(a, 2), true); }
    u32(a) { return this.view.getUint32(this.off(a, 4), true); }
    i32(a) { return this.view.getInt32(this.off(a, 4), true); }
    w8(a, v) { this.bytes[this.off(a, 1)] = v; }
    w16(a, v) { this.view.setUint16(this.off(a, 2), v & 0xffff, true); }
    w32(a, v) { this.view.setUint32(this.off(a, 4), v >>> 0, true); }
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { Mem };
  else root.CMMem = { Mem };
})(this);
