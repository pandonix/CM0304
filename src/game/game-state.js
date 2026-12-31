// W1-A: game state files (CMGS, tools/game-oracle/gstate.py) in JS.
//
// The Unicorn oracle's states (the loaded game, and the load cut into steps
// by tools/game-oracle/w1a_steps.py) are written as CMGS files under
// copy/game-oracle/ (save- and exe-derived, never in git). A file is
// zlib(deflate) of 'CMGS', u32 version 1, u32 header length, a JSON
// header, then a payload the header points into. A record is a full state
// or the change from the previous record; see gstate.py for the fields.
//
//   decode(bytes)            inflated or deflated bytes -> {header, payload}
//   emptyState()             the state before any record
//   applyRecord(st, rec)     apply one record (in place)
//   readState(path)          node: one file -> state
//   replaySteps(dir, upto)   node: records 0..upto of a step directory
//   encodeFull(st)           a full record (deflated bytes) of a state
//   stateOf(m, env)          a state from a GameMem (+ GameEnv)
//
// A state: { regions: {data, heap, stack, teb: {lo, buf, len}}, sizes:
// Map(addr -> requested size), free: Map(capacity -> [addr]), brk, live,
// tick, rand, tm, nextFind, game, files: Map(FILE* -> {path, mode, pos,
// writing, dirty, data}), finds: Map(handle -> [[name, isDir, size]]),
// vfs: {overlay: Map(path -> bytes), deleted: Set, dirs: Set}, meta }.
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const REGIONS = ['data', 'heap', 'stack', 'teb'];
  const MAGIC = 0x53474d43;      // 'CMGS' little-endian

  function inflate(bytes) {
    if (bytes[0] === 0x43 && bytes[1] === 0x4d && bytes[2] === 0x47 && bytes[3] === 0x53) return bytes;
    if (!node) throw new Error('CMGS: pass inflated bytes (inflateAsync) outside node');
    return new Uint8Array(require('zlib').inflateSync(bytes));
  }
  // Browser: DecompressionStream('deflate') reads zlib-wrapped data.
  async function inflateAsync(bytes) {
    if (bytes[0] === 0x43 && bytes[1] === 0x4d) return bytes;
    const ds = new DecompressionStream('deflate');
    const buf = await new Response(new Blob([bytes]).stream().pipeThrough(ds)).arrayBuffer();
    return new Uint8Array(buf);
  }

  function decode(bytes) {
    const raw = inflate(bytes);
    const v = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
    if (v.getUint32(0, true) !== MAGIC) throw new Error('not a CMGS file');
    if (v.getUint32(4, true) !== 1) throw new Error('CMGS version ' + v.getUint32(4, true));
    const hl = v.getUint32(8, true);
    const header = JSON.parse(new TextDecoder('utf-8').decode(raw.subarray(12, 12 + hl)));
    return { header, payload: raw.subarray(12 + hl) };
  }

  function u32s(pay, off, count) {
    const v = new DataView(pay.buffer, pay.byteOffset + off, count * 4);
    const out = new Array(count);
    for (let i = 0; i < count; i++) out[i] = v.getUint32(4 * i, true);
    return out;
  }

  function emptyState() {
    const regions = {};
    for (const r of REGIONS) regions[r] = { lo: 0, buf: new Uint8Array(0), len: 0 };
    return { regions, sizes: new Map(), free: new Map(), brk: 0x31000000, live: 0, tick: 0, rand: 0, tm: null,
      nextFind: 1, game: undefined, files: new Map(), finds: new Map(),
      vfs: { overlay: new Map(), deleted: new Set(), dirs: new Set() }, meta: {} };
  }

  function setLength(g, n) {
    if (n > g.buf.length) {
      let c = Math.max(g.buf.length, 1 << 16);
      while (c < n) c *= 2;
      if (c > n + (64 << 20)) c = n + (16 << 20);
      const b = new Uint8Array(c);
      b.set(g.buf.subarray(0, g.len));
      g.buf = b;
    }
    if (n < g.len) g.buf.fill(0, n, g.len);
    g.len = n;
  }

  function applyRecord(st, rec) {
    const h = rec.header, pay = rec.payload;
    if (h.kind === 'full') {
      const e = emptyState();
      for (const k of Object.keys(e)) st[k] = e[k];
    } else if (h.kind !== 'delta') throw new Error('not a state record: ' + h.kind);
    for (const [r, [lo, n]] of Object.entries(h.regions)) {
      const g = st.regions[r];
      g.lo = lo;
      setLength(g, n);
    }
    for (const [r, off, n, po] of h.ranges) st.regions[r].buf.set(pay.subarray(po, po + n), off);
    const s = h.sizes;
    if (s.reset) st.sizes = new Map();
    const set = u32s(pay, s.set[0], 2 * s.set[1]);
    for (let i = 0; i < s.set[1]; i++) st.sizes.set(set[2 * i], set[2 * i + 1]);
    for (const a of u32s(pay, s.del[0], s.del[1])) st.sizes.delete(a);
    // a 4th field (W2b-REC3, gstate.record lean): the first `keep` entries stay
    const oldFree = st.free;
    st.free = new Map(h.free.map(([cap, po, k, keep]) => [cap, keep ? oldFree.get(cap).slice(0, keep).concat([...u32s(pay, po, k)]) : u32s(pay, po, k)]));
    st.brk = h.brk; st.live = h.live; st.tick = h.tick; st.rand = h.rand; st.tm = h.tm;
    st.nextFind = h.next_find;
    if ('game' in h) st.game = h.game;
    // payload offset -1: the buffer this FILE* had in the previous record
    const oldFiles = st.files;
    st.files = new Map(h.files.map(([f, path, mode, pos, writing, dirty, po, n]) =>
      [f, { path, mode, pos, writing, dirty, data: po === -1 ? oldFiles.get(f).data : pay.slice(po, po + n) }]));
    st.finds = new Map(h.finds.map(([k, v]) => [k, v.map(e => e.slice())]));
    for (const [name, po, n, a, z] of h.vfs.set) {
      const p = pay.subarray(po, po + n);
      if (!a && !z) { st.vfs.overlay.set(name, p.slice()); continue; }
      const old = st.vfs.overlay.get(name);      // lean: a first and z last bytes of the old file around it
      const f = new Uint8Array(a + n + z);
      f.set(old.subarray(0, a), 0); f.set(p, a); f.set(old.subarray(old.length - z), a + n);
      st.vfs.overlay.set(name, f);
    }
    for (const name of h.vfs.del) st.vfs.overlay.delete(name);
    if (h.vfs.deleted) st.vfs.deleted = new Set(h.vfs.deleted);     // null: unchanged
    if (h.vfs.dirs) st.vfs.dirs = new Set(h.vfs.dirs);
    st.meta = h.meta || {};
    return st;
  }

  function readState(path) {
    const fs = require('fs');
    return applyRecord(emptyState(), decode(new Uint8Array(fs.readFileSync(path))));
  }

  // node: the step directory's index (copy/game-oracle/steps/<save>/index.json)
  function stepIndex(dir) {
    const fs = require('fs');
    const path = require('path');
    return JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8'));
  }
  // node: the state after record `upto` (inclusive; default: the last).
  function replaySteps(dir, upto = Infinity, each = null) {
    const fs = require('fs');
    const path = require('path');
    const files = fs.readdirSync(dir).filter(x => /^\d{3}\.cmgs$/.test(x)).sort();
    const st = emptyState();
    for (let i = 0; i < files.length && i <= upto; i++) {
      applyRecord(st, decode(new Uint8Array(fs.readFileSync(path.join(dir, files[i])))));
      if (each) each(i, st);
    }
    return st;
  }

  // -- writing --------------------------------------------------------------------
  class Payload {
    constructor() { this.parts = []; this.n = 0; }
    add(b) { const off = this.n; this.parts.push(b); this.n += b.length; return off; }
    bytes() {
      const out = new Uint8Array(this.n);
      let o = 0;
      for (const p of this.parts) { out.set(p, o); o += p.length; }
      return out;
    }
  }
  function packU32(arr) {
    const b = new Uint8Array(arr.length * 4);
    const v = new DataView(b.buffer);
    arr.forEach((x, i) => v.setUint32(4 * i, x >>> 0, true));
    return b;
  }

  function encodeFull(st, meta = {}) {
    const pay = new Payload();
    const h = { kind: 'full', meta, regions: {}, ranges: [] };
    for (const r of REGIONS) {
      const g = st.regions[r];
      h.regions[r] = [g.lo, g.len];
      if (g.len) h.ranges.push([r, 0, g.len, pay.add(g.buf.subarray(0, g.len))]);
    }
    const items = [...st.sizes].sort((a, b) => a[0] - b[0]);
    h.sizes = { reset: true, set: [pay.add(packU32(items.flat())), items.length], del: [pay.add(new Uint8Array(0)), 0] };
    h.free = [...st.free].filter(([, l]) => l.length).sort((a, b) => a[0] - b[0])
      .map(([cap, l]) => [cap, pay.add(packU32(l)), l.length]);
    h.brk = st.brk; h.live = st.live; h.tick = st.tick; h.rand = st.rand; h.tm = st.tm; h.next_find = st.nextFind;
    if (st.game !== undefined) h.game = st.game;
    h.files = [...st.files].sort((a, b) => a[0] - b[0]).map(([f, o]) =>
      [f, o.path, o.mode, o.pos, !!o.writing, !!o.dirty, pay.add(o.data), o.data.length]);
    h.finds = [...st.finds].sort((a, b) => a[0] - b[0]).map(([k, v]) => [k, v.map(e => e.slice())]);
    h.vfs = { set: [...st.vfs.overlay].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
      .map(([k, v]) => [k, pay.add(v), v.length]), del: [], deleted: [...st.vfs.deleted].sort(), dirs: [...st.vfs.dirs].sort() };
    const hb = new TextEncoder().encode(JSON.stringify(h));
    const p = pay.bytes();
    const raw = new Uint8Array(12 + hb.length + p.length);
    const v = new DataView(raw.buffer);
    v.setUint32(0, MAGIC, true); v.setUint32(4, 1, true); v.setUint32(8, hb.length, true);
    raw.set(hb, 12); raw.set(p, 12 + hb.length);
    return node ? new Uint8Array(require('zlib').deflateSync(raw, { level: 1 })) : raw;
  }

  // A state from a live GameMem (heap, .data, allocator; the stack and
  // thread block when mapped) and a GameEnv (counters, files, overlay).
  function stateOf(m, env, base) {
    const st = emptyState();
    const reg = (lo, bytes) => ({ lo, buf: bytes.slice(), len: bytes.length });
    st.regions.heap = reg(m.heap.base, m.heapBytes());
    if (m.data) st.regions.data = reg(0x00d09000, m.data);
    for (const s of m.segments) {
      if (s.base === 0x30000000) st.regions.stack = reg(s.base, s.bytes);
      if (s.base === 0x0efe0000) st.regions.teb = reg(s.base, s.bytes);
    }
    if (base) {
      for (const r of ['stack', 'teb']) if (!st.regions[r].len && base.regions[r].len) {
        const g = base.regions[r], buf = g.buf.slice(0, g.len);
        // only its upper part may be mapped (game-host.js open): what is there
        // now, dead bytes too, for the original reads some of them
        for (const s of m.segments) if (s.base > g.lo && s.base + s.bytes.length <= g.lo + g.len) buf.set(s.bytes, s.base - g.lo);
        st.regions[r] = { lo: g.lo, buf, len: g.len };
      }
    }
    st.sizes = new Map(m.arena.sizes);
    st.free = new Map([...m.arena.free].map(([k, v]) => [k, v.slice()]));
    st.brk = m.brk; st.live = m.arena.live;
    const src = env || base || null;
    if (src) {
      st.tick = src.tick; st.rand = src.rand; st.tm = src.tm; st.nextFind = src.nextFind;
      st.files = new Map([...src.files].map(([k, o]) => [k, Object.assign({}, o, { data: o.data.slice() })]));
      st.finds = new Map([...src.finds].map(([k, v]) => [k, v.map(e => e.slice())]));
      const vf = src.vfs;
      st.vfs = { overlay: new Map(vf.overlay), deleted: new Set(vf.deleted), dirs: new Set(vf.dirs) };
    }
    if (base && base.game !== undefined) st.game = base.game;
    return st;
  }

  // Exact equality of two states (gstate.same): list of what differs.
  function sameState(a, b) {
    const bad = [];
    const eqBytes = (x, y) => {
      if (x.length !== y.length) return false;
      for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false;
      return true;
    };
    for (const r of REGIONS) {
      const x = a.regions[r], y = b.regions[r];
      if (x.len !== y.len || !eqBytes(x.buf.subarray(0, x.len), y.buf.subarray(0, y.len))) bad.push('mem.' + r);
    }
    if (a.sizes.size !== b.sizes.size || [...a.sizes].some(([k, v]) => b.sizes.get(k) !== v)) bad.push('sizes');
    const fl = s => JSON.stringify([...s.free].filter(([, l]) => l.length).sort((p, q) => p[0] - q[0]));
    if (fl(a) !== fl(b)) bad.push('free');
    for (const k of ['brk', 'live', 'tick', 'rand', 'tm', 'nextFind']) if (a[k] !== b[k]) bad.push(k);
    const fs = s => [...s.files].sort((p, q) => p[0] - q[0]);
    const fa = fs(a), fb = fs(b);
    if (fa.length !== fb.length || fa.some(([k, o], i) => {
      const [k2, o2] = fb[i];
      return k !== k2 || o.path !== o2.path || o.mode !== o2.mode || o.pos !== o2.pos || !!o.writing !== !!o2.writing
        || !!o.dirty !== !!o2.dirty || !eqBytes(o.data, o2.data);
    })) bad.push('files');
    if (JSON.stringify([...a.finds].sort()) !== JSON.stringify([...b.finds].sort())) bad.push('finds');
    const va = a.vfs, vb = b.vfs;
    if (va.overlay.size !== vb.overlay.size || [...va.overlay].some(([k, v]) => !vb.overlay.has(k) || !eqBytes(v, vb.overlay.get(k)))
      || JSON.stringify([...va.deleted].sort()) !== JSON.stringify([...vb.deleted].sort())
      || JSON.stringify([...va.dirs].sort()) !== JSON.stringify([...vb.dirs].sort())) bad.push('vfs');
    return bad;
  }

  const api = { decode, inflate, inflateAsync, emptyState, applyRecord, readState, stepIndex, replaySteps,
    encodeFull, stateOf, sameState, REGIONS };
  if (node && module.exports) module.exports = api;
  else root.CMGameState = api;
})(this);
