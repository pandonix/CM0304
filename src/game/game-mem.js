// W1-A: the whole game's memory in the original's layout (docs/game-heap.md).
//
// The match module's Mem (src/core/mem.js) holds one match: a bump heap
// that never reuses memory. The whole game (plan G3 = A) lives in the heap
// the original's load-game (0043bb30) builds, 55 MB for save 222, and in
// the exe's .data (2.7 MB) that points into it. W1 rebuilds that heap in JS
// and compares it byte for byte with the Unicorn oracle's, so the addresses
// must be the oracle's too. They come from the oracle's stand-in for the C
// runtime's allocator (tools/game-oracle/gamevm.py GameVM.alloc / free /
// _realloc), not from msvcr71's real heap; GameMem reproduces that stand-in
// exactly:
//
//   * the heap starts at 0x31000000 and grows upward (brk);
//   * a request of n bytes takes a block of capacity(n): 16-byte steps up
//     to 4 KB, the next power of two above;
//   * freed blocks go on a free list per capacity; an allocation takes the
//     last freed block of its capacity first, and clears all of it;
//     otherwise it takes fresh memory at brk (which is zero);
//   * realloc: same capacity -> same block (the requested size changes,
//     nothing is cleared); the last block before brk grows in place;
//     otherwise a new block, the old contents copied, the old block freed.
//
// The C-runtime stand-ins that allocate (fopen's 0x20 FILE, localtime's
// 0x24 result buffer) are in game-env.js and allocate through this heap.
//
// Segments: the heap; the exe's .data (+ .bss) at 0x00d09000, mapped from
// the user's own cm0304.exe (node: copy/CM0304-MC/cm0304.exe; elsewhere the
// caller passes the exe's bytes) or from a saved state; optionally .rdata
// (read-only by use), the oracle's stack and thread block when a state
// carries them.
//
// Byte access, views (Object.create) and the shared arena are Mem's: a
// view allocates from the one heap. The arena gains the free lists and the
// live-byte count. Mem itself is not changed (the match engine keeps its
// bump allocator).
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const { Mem } = node ? require('../core/mem.js') : root.CMMem;

  const HEAP_BASE = 0x31000000;
  const HEAP_LIMIT = 0x7c000000;            // the oracle maps the heap up to here (below msvcr71)
  const DATA_LO = 0x00d09000;
  const DATA_HI = 0x00d09000 + 0x28beac;    // .data with .bss (virtual size)
  const RDATA_LO = 0x00ab5000;
  const STACK = 0x30000000;
  const STACK_SIZE = 0x00800000;
  const TEB = 0x0efe0000;

  // The stand-in's block size for a request (gamevm.GameVM.capacity).
  function capacity(size) {
    const n = (Math.max(size, 1) + 15) & ~15;
    if (n <= 4096) return n;
    let c = 8192;
    while (c < n) c *= 2;
    return c;
  }

  // The exe's sections: [{name, va, vsize, bytes (raw, zero-filled to vsize)}].
  function peSections(exe) {
    const d = exe instanceof Uint8Array ? exe : new Uint8Array(exe);
    const v = new DataView(d.buffer, d.byteOffset, d.byteLength);
    const pe = v.getUint32(0x3c, true);
    if (v.getUint32(pe, true) !== 0x4550) throw new Error('cm0304.exe: not a PE file');
    const nsec = v.getUint16(pe + 6, true), optSize = v.getUint16(pe + 20, true), opt = pe + 24;
    const imageBase = v.getUint32(opt + 28, true);
    const out = [];
    for (let i = 0, s = opt + optSize; i < nsec; i++, s += 40) {
      let name = '';
      for (let k = 0; k < 8 && d[s + k]; k++) name += String.fromCharCode(d[s + k]);
      const vsize = v.getUint32(s + 8, true), va = imageBase + v.getUint32(s + 12, true);
      const rsize = v.getUint32(s + 16, true), rptr = v.getUint32(s + 20, true);
      const bytes = new Uint8Array(Math.max(vsize, rsize));
      bytes.set(d.subarray(rptr, rptr + Math.min(rsize, vsize)));
      out.push({ name, va: va >>> 0, vsize, bytes });
    }
    return out;
  }

  let exeCache = null;
  // node: the user's own exe in copy/ (not in git). Throws when absent.
  function readExe() {
    if (exeCache) return exeCache;
    const fs = require('fs');
    const path = require('path');
    exeCache = new Uint8Array(fs.readFileSync(path.join(__dirname, '..', '..', 'copy', 'CM0304-MC', 'cm0304.exe')));
    return exeCache;
  }
  function exePath() {
    const path = require('path');
    return path.join(__dirname, '..', '..', 'copy', 'CM0304-MC', 'cm0304.exe');
  }

  // Numbers that stand in the exe's code (the immediates of instructions that
  // fill a table), read from the user's exe when they are needed: the source
  // holds only where they are. node reads copy/'s exe; elsewhere the caller
  // gives the bytes to useExe first.
  let code = null;
  // the exe's bytes for every module (a page has no file to read them from)
  function useExe(exe) { exeCache = exe; setCode(exe); }
  function setCode(exe) {
    const s = peSections(exe).find(x => x.name === '.text');
    code = { lo: s.va, view: new DataView(s.bytes.buffer, s.bytes.byteOffset, s.bytes.byteLength) };
  }
  // the immediate at an address: one byte with its sign, 2 and 4 bytes without
  function imm(a, size = 1) {
    if (code === null) {
      if (!node) throw new Error('the exe is needed: CMGameMem.setCode first');
      setCode(readExe());
    }
    const o = a - code.lo;
    return size === 1 ? code.view.getInt8(o) : size === 2 ? code.view.getUint16(o, true) : code.view.getUint32(o, true);
  }
  // The return address of a call that function `fn` makes: to the address
  // `to`, or (to = null) through slot `slot` of a vftable. 0 when its code has
  // no such call, or more than one, or when the exe is not at hand. `end`: no
  // function that is known begins before it. Read from the user's exe.
  // A list that grows calls realloc (00a3ff4c), and once more after 00973fe0
  // when there was no memory: that second call never runs and does not count.
  const REALLOC = 0x00a3ff4c, WAIT = 0x00973fe0;
  // is this number pushed as a constant in the 32 bytes before o?
  function pushed(v, o, x) {
    for (let k = o - 5; k >= o - 32 && k >= 0; k--) if (v.getUint8(k) === 0x68 && v.getUint32(k + 1, true) === x) return true;
    return false;
  }
  // the filling after a function begins at o: up to a multiple of 16, after a
  // ret or a jump (one or two bytes of it can stand between two functions)
  function fills(v, lo, o) {
    let e = o;
    while (v.getUint8(e) === 0xcc) e++;
    return (lo + e) % 16 === 0 && (v.getUint8(o - 1) === 0xc3 || v.getUint8(o - 3) === 0xc2 || v.getUint8(o - 5) === 0xe9 || v.getUint8(o - 2) === 0xeb);
  }
  // `type`: only the calls with this number pushed just before (the class a
  // cast is to: a function can hold several casts, 00a40114).
  function returnAddress(fn, to, slot, end, type) {
    if (code === null) {
      if (!node) return 0;
      try { setCode(readExe()); } catch (e) { return 0; }
    }
    const v = code.view, lo = code.lo;
    if (fn < lo) return 0;
    let found = 0, again = false;
    for (let o = fn - lo, n = Math.min(end - lo, v.byteLength - 8); o < n; o++) {
      const b = v.getUint8(o);
      let ra = 0;
      if (b === 0xcc) { if ((v.getUint8(o + 1) === 0xcc && v.getUint8(o + 2) === 0xcc) || fills(v, lo, o)) break; }
      else if (to !== null) {
        if (b !== 0xe8) continue;
        const x = lo + o + 5 + v.getInt32(o + 1, true);
        if (to === REALLOC && x === WAIT) again = true;
        else if (x === to && (!type || pushed(v, o, type))) { if (again) again = false; else ra = lo + o + 5; }
      }
      else if (b === 0xff) {
        const mod = v.getUint8(o + 1), long = (mod & 0xf8) === 0x90;
        if (mod === 0x54 || mod === 0x94) continue;                         // through the stack
        if ((mod & 0xf8) === 0x50 ? v.getUint8(o + 2) === slot : long ? v.getUint32(o + 2, true) === slot
          : slot === 0 && (mod & 0xf8) === 0x10 && mod !== 0x14 && mod !== 0x15) ra = lo + o + (long ? 6 : (mod & 0xf8) === 0x50 ? 3 : 2);
      }
      if (ra !== 0) { if (found !== 0) return 0; found = ra; }
    }
    return found;
  }
  // The first call after the address `from` to the address `to`, or (to = null)
  // through slot `slot` of a vftable: its return address, or 0. For ports that
  // make their calls in the order of the code.
  function nextCall(from, to, slot) {
    if (code === null) {
      if (!node) return 0;
      try { setCode(readExe()); } catch (e) { return 0; }
    }
    const v = code.view, lo = code.lo;
    for (let o = from - lo, n = Math.min(o + 0x400, v.byteLength - 8); o < n; o++) {
      const b = v.getUint8(o), mod = v.getUint8(o + 1);
      if (to !== null ? b === 0xe8 && lo + o + 5 + v.getInt32(o + 1, true) === to : b === 0xff && (mod & 0xf8) === 0x50 && mod !== 0x54 && v.getUint8(o + 2) === slot)
        return lo + o + (to !== null ? 5 : 3);
    }
    return 0;
  }
  // n of them, one every `step` bytes; and those at a list of addresses
  const imms = (first, step, n, size = 1) => Array.from({ length: n }, (_, k) => imm(first + step * k, size));
  const immsAt = (list, size = 1) => list.map(a => imm(a, size));

  class GameMem extends Mem {
    // opts.heapBytes: initial heap buffer (grows on demand up to HEAP_LIMIT).
    constructor(opts = {}) {
      super(HEAP_BASE, opts.heapBytes || (64 << 20));
      this.arena.free = new Map();          // capacity -> [addr], the last reused first
      this.arena.live = 0;                  // capacity bytes of live blocks (gamevm .live)
      this.arena.peak = 0;
      this.dataSeg = null;
    }
    get freeLists() { return this.arena.free; }
    get live() { return this.arena.live; }
    set live(v) { this.arena.live = v; }

    // -- segments --------------------------------------------------------------
    // .data from the exe (as the image is mapped, before any code runs), or
    // given bytes (a saved state's .data).
    mapData(bytes) {
      let b = bytes;
      if (!b) {
        const s = peSections(readExe()).find(x => x.va === DATA_LO);
        b = s.bytes.slice(0, DATA_HI - DATA_LO);
      }
      if (b.length !== DATA_HI - DATA_LO) throw new Error('.data: wrong length ' + b.length);
      if (this.dataSeg) { this.dataSeg.bytes.set(b); return this.dataSeg; }
      this.dataSeg = this.addSegment(DATA_LO, b);
      return this.dataSeg;
    }
    // .rdata (vftables, constant tables): read-only by use.
    mapRdata(exe) {
      const s = peSections(exe || readExe()).find(x => x.va === RDATA_LO);
      return this.addSegment(RDATA_LO, s.bytes);
    }
    get data() { return this.dataSeg ? this.dataSeg.bytes : null; }

    // The heap bytes in use: [HEAP_BASE, brk).
    heapBytes() { return this.heap.bytes.subarray(0, this.brk - HEAP_BASE); }

    _grow(end) {
      const h = this.heap;
      if (end <= h.end) return;
      if (end > HEAP_LIMIT) throw new RangeError('game heap exhausted');
      let n = h.bytes.length;
      while (HEAP_BASE + n < end) n *= 2;
      n = Math.min(n, HEAP_LIMIT - HEAP_BASE);
      const bytes = new Uint8Array(n);
      bytes.set(h.bytes);
      const seg = new h.constructor(HEAP_BASE, bytes);
      this.heap = seg;
      this.segments[0] = seg;
      this.bytes = bytes;
    }

    // -- allocator (gamevm.GameVM.alloc / free / _realloc) -----------------------
    alloc(size, fill = 0) {
      const a = this.arena;
      size >>>= 0;
      const n = capacity(size);
      const fl = a.free.get(n);
      let addr;
      if (fl && fl.length) {
        addr = fl.pop();
        this.heap.bytes.fill(0, addr - HEAP_BASE, addr - HEAP_BASE + n);
      } else {
        addr = a.brk;
        this._grow(addr + n);
        a.brk = addr + n;
      }
      a.sizes.set(addr, size);
      a.live += n;
      if (a.brk - HEAP_BASE > a.peak) a.peak = a.brk - HEAP_BASE;
      if (fill) this.heap.bytes.fill(fill, addr - HEAP_BASE, addr - HEAP_BASE + size);
      return addr;
    }
    malloc(size) { return this.alloc(size); }
    calloc(k, n) { return this.alloc(Math.imul(k, n) >>> 0); }
    free(p) {
      p >>>= 0;
      if (!p) return 0;
      const a = this.arena;
      const size = a.sizes.get(p);
      if (size === undefined) throw new Error('free of a pointer not allocated: 0x' + p.toString(16));
      a.sizes.delete(p);
      const n = capacity(size);
      a.live -= n;
      let fl = a.free.get(n);
      if (!fl) { fl = []; a.free.set(n, fl); }
      fl.push(p);
      return 0;
    }
    realloc(p, n) {
      p >>>= 0; n >>>= 0;
      if (p === 0) return this.alloc(n);
      if (n === 0) { this.free(p); return 0; }
      const a = this.arena;
      const old = a.sizes.get(p);
      if (old === undefined) throw new Error('realloc of a pointer not allocated: 0x' + p.toString(16));
      const cap = capacity(old), neu = capacity(n);
      if (neu === cap) { a.sizes.set(p, n); return p; }
      if (p + cap === a.brk && neu > cap) {
        // the last block grows in place
        this._grow(p + neu);
        a.brk = p + neu;
        a.sizes.set(p, n);
        a.live += neu - cap;
        if (a.brk - HEAP_BASE > a.peak) a.peak = a.brk - HEAP_BASE;
        return p;
      }
      const q = this.alloc(n);
      const k = Math.min(old, n);
      if (k) this.heap.bytes.copyWithin(q - HEAP_BASE, p - HEAP_BASE, p - HEAP_BASE + k);
      this.free(p);
      return q;
    }
    // memmove for any mapped range (Mem.copy goes byte by byte through u8/w8)
    copy(dst, src, n) {
      dst >>>= 0; src >>>= 0;
      const h = this.heap;
      if (dst >= h.base && dst + n <= h.end && src >= h.base && src + n <= h.end) {
        h.bytes.copyWithin(dst - h.base, src - h.base, src - h.base + n);
        return;
      }
      super.copy(dst, src, n);
    }
    read(addr, n) {
      const s = this.seg(addr, n), o = (addr >>> 0) - s.base;
      return s.bytes.slice(o, o + n);
    }
    write(addr, bytes) {
      const s = this.seg(addr, bytes.length), o = (addr >>> 0) - s.base;
      s.bytes.set(bytes, o);
    }

    // -- states ------------------------------------------------------------------
    // A memory from a decoded state (game-state.js): heap, .data, the
    // allocator; the stack and thread block too when withStack.
    static fromState(st, opts = {}) {
      const heap = st.regions.heap;
      const used = heap.len;
      const m = new GameMem({ heapBytes: Math.max(opts.heapBytes || 0, used + (opts.slack || (8 << 20))) });
      if (heap.lo !== HEAP_BASE) throw new Error('heap base 0x' + heap.lo.toString(16));
      m.heap.bytes.set(heap.buf.subarray(0, used));
      m.arena.brk = st.brk;
      if (HEAP_BASE + used !== st.brk) throw new Error('heap length and brk disagree');
      m.arena.sizes = new Map(st.sizes);
      m.arena.free = new Map([...st.free].map(([k, v]) => [k, v.slice()]));
      m.arena.live = st.live;
      m.arena.peak = st.brk - HEAP_BASE;
      if (st.regions.data && st.regions.data.len) m.mapData(st.regions.data.buf.slice(0, st.regions.data.len));
      if (opts.withStack) {
        for (const r of ['stack', 'teb']) {
          const g = st.regions[r];
          if (g && g.len) m.addSegment(g.lo, g.buf.slice(0, g.len));
        }
      }
      return m;
    }
  }

  const api = { GameMem, capacity, peSections, readExe, useExe, exePath, setCode, returnAddress, nextCall, imm, imms, immsAt, HEAP_BASE, HEAP_LIMIT, DATA_LO, DATA_HI,
    RDATA_LO, STACK, STACK_SIZE, TEB };
  if (node && module.exports) module.exports = api;
  else root.CMGameMem = api;
})(this);
