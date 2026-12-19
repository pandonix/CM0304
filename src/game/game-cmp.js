// W1-A: compare two whole-game memories with the W1 rules
// (tools/game-oracle/heapmap_cmp.py compare, docs/game-heap.md section 5):
//
//   1. the live block lists must agree (addresses and requested sizes);
//   2. inside a live block every byte counts (fields, padding, all);
//   3. the slack between a block's requested size and its capacity must be
//      the same on both sides, byte for byte (W2-SLK: a realloc that shrinks
//      within the same capacity keeps the old tail bytes, in the original
//      and in game-mem.js alike). slack_differs counts the blocks whose
//      slack differs (one `first` line each, at the first differing byte);
//      slack_nonzero [a, b] still counts the blocks with nonzero slack on
//      each side, for information only (not part of `equal`);
//   4. freed blocks are dead: contents not compared, only counted;
//   5. .data byte for byte, apart from ignore ranges [lo, hi);
//   6. differences grouped by the block's label (heapmap.py: class, pool
//      slot class, pointer-graph label) and the offset inside the object
//      (pool slots and arrays: offset inside the element), as
//      "CLUB +0x5c: 1".
//
// The result has the same fields and texts as the Python comparator's, so
// the two can be checked against each other (src/test/game-cmp.test.js).
//
// a and b: a state (game-state.js) or a GameMem. labels: loadLabels() of
// heapmap.py's labels for a's state (tools/game-oracle/w1a_export.py),
// optional ('?' without).
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const GM = node ? require('./game-mem.js') : root.CMGameMem;
  const { capacity, HEAP_BASE, DATA_LO } = GM;
  const KIND = ['class', 'array', 'pool', 'other'];

  // A comparison view of a state or a GameMem.
  function view(x) {
    if (x.regions) {
      return { heap: x.regions.heap.buf.subarray(0, x.regions.heap.len), data: x.regions.data.buf.subarray(0, x.regions.data.len),
        sizes: x.sizes, free: x.free };
    }
    return { heap: x.heapBytes(), data: x.data || new Uint8Array(0), sizes: x.arena.sizes, free: x.arena.free };
  }

  // labels-<save>.cmgs (decoded by game-state.js decode) -> lookup
  function loadLabels(rec) {
    const h = rec.header, pay = rec.payload;
    if (h.kind !== 'labels') throw new Error('not a labels record');
    const [bo, nb] = h.blocks;
    const bv = new DataView(pay.buffer, pay.byteOffset + bo, nb * 16);
    const block = new Map();
    for (let i = 0; i < nb; i++) {
      const a = bv.getUint32(16 * i, true);
      block.set(a, { name: h.names[bv.getUint32(16 * i + 4, true)], kind: KIND[bv.getUint32(16 * i + 8, true)],
        stride: bv.getUint32(16 * i + 12, true), slot0: -1 });
    }
    const [so, ns] = h.slots;
    const slots = new Uint16Array(ns);
    const sv = new DataView(pay.buffer, pay.byteOffset + so, ns * 2);
    for (let i = 0; i < ns; i++) slots[i] = sv.getUint16(2 * i, true);
    for (const [a, first] of h.pages) block.get(a).slot0 = first;
    return { names: h.names, block, slots };
  }

  function hex8(v) { return '0x' + (v >>> 0).toString(16).padStart(8, '0'); }
  function hx2(v) { return v < 0 ? '-1' : v.toString(16).padStart(2, '0'); }

  function compare(a, b, opts = {}) {
    const ignore = opts.ignoreData || [];
    const labels = opts.labels || null;
    const limit = opts.limit === undefined ? 40 : opts.limit;
    const A = view(a), B = view(b);
    const res = { blocks_only_a: 0, blocks_only_b: 0, size_differs: 0, live_bytes: 0, slack_nonzero: [0, 0], slack_differs: 0,
      dead_bytes_differ: 0, data_bytes: 0, by_label: {}, first: [] };
    for (const k of A.sizes.keys()) if (!B.sizes.has(k)) res.blocks_only_a++;
    for (const k of B.sizes.keys()) if (!A.sizes.has(k)) res.blocks_only_b++;
    const ha = A.heap, hb = B.heap;
    const by = new Map();
    const common = [...A.sizes.keys()].filter(k => B.sizes.has(k)).sort((x, y) => x - y);
    for (const blk of common) {
      const n = A.sizes.get(blk);
      if (B.sizes.get(blk) !== n) { res.size_differs++; continue; }
      const o = blk - HEAP_BASE;
      const yShort = o + n > hb.length;
      let differs = yShort;
      if (!differs) for (let i = 0; i < n; i++) if (ha[o + i] !== hb[o + i]) { differs = true; break; }
      if (differs) {
        const L = labels && labels.block.get(blk);
        for (let i = 0; i < n; i++) {
          const yi = yShort ? -1 : hb[o + i];
          if (yi === ha[o + i]) continue;
          res.live_bytes++;
          let lab = L ? L.name : '?', off = i;
          if (L && L.kind === 'pool') {
            lab = labels.names[labels.slots[L.slot0 + Math.floor(i / L.stride)]];
            off = i % L.stride;
          } else if (L && L.kind === 'array') off = i % L.stride;
          let r = by.get(lab);
          if (!r) { r = { bytes: 0, blocks: new Set(), fields: new Map() }; by.set(lab, r); }
          r.bytes++;
          r.blocks.add(blk);
          const f = off & ~3;
          r.fields.set(f, (r.fields.get(f) || 0) + 1);
          if (res.first.length < limit) res.first.push(`${hex8(blk + i)} ${lab} +0x${off.toString(16)}: ${hx2(ha[o + i])} != ${hx2(yi)}`);
        }
      }
      const c = capacity(n);
      [ha, hb].forEach((h, k) => {
        const end = Math.min(o + c, h.length);
        for (let i = o + n; i < end; i++) if (h[i]) { res.slack_nonzero[k]++; break; }
      });
      // the two slack tails (cut at the end of a short heap) must be equal
      const la = Math.max(0, Math.min(o + c, ha.length) - o - n), lb = Math.max(0, Math.min(o + c, hb.length) - o - n);
      let j = 0;
      while (j < la && j < lb && ha[o + n + j] === hb[o + n + j]) j++;
      if (j < la || j < lb) {
        res.slack_differs++;
        const lab = labels && labels.block.get(blk) ? labels.block.get(blk).name : '?';
        const xs = j < la ? ha[o + n + j] : -1, ys = j < lb ? hb[o + n + j] : -1;
        if (res.first.length < limit) res.first.push(`${hex8(blk + n + j)} ${lab} slack +0x${(n + j).toString(16)}: ${hx2(xs)} != ${hx2(ys)}`);
      }
    }
    const dead = new Set();
    for (const s of [A, B]) for (const [cap, lst] of s.free) for (const p of lst) dead.add(p + ':' + cap);
    for (const key of dead) {
      const [p, cap] = key.split(':').map(Number);
      const o = p - HEAP_BASE;
      const x = ha.subarray(Math.min(o, ha.length), Math.min(o + cap, ha.length));
      const y = hb.subarray(Math.min(o, hb.length), Math.min(o + cap, hb.length));
      let d = x.length !== y.length;
      if (!d) for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) { d = true; break; }
      if (d) res.dead_bytes_differ++;
    }
    const da = A.data, db = B.data;
    const n = Math.min(da.length, db.length);
    for (let i = 0; i < n; i++) {
      if (da[i] === db[i]) continue;
      const addr = DATA_LO + i;
      if (ignore.some(([lo, hi]) => addr >= lo && addr < hi)) continue;
      res.data_bytes++;
      if (res.first.length < limit) res.first.push(`.data ${hex8(addr)}: ${hx2(da[i])} != ${hx2(db[i])}`);
    }
    const rows = [...by].sort((x, y) => y[1].bytes - x[1].bytes);
    for (const [k, v] of rows) {
      res.by_label[k] = { bytes: v.bytes, blocks: v.blocks.size,
        fields: [...v.fields].sort((x, y) => x[0] - y[0]).slice(0, 12).map(([f, c]) => `+0x${f.toString(16)}:${c}`).join(',') };
    }
    res.equal = !(res.blocks_only_a || res.blocks_only_b || res.size_differs || res.live_bytes
      || res.slack_differs || res.data_bytes);
    return res;
  }

  // One line per finding, for logs.
  function describe(r) {
    const out = [r.equal ? 'equal' : 'differs'];
    for (const k of ['blocks_only_a', 'blocks_only_b', 'size_differs', 'live_bytes', 'slack_differs', 'dead_bytes_differ', 'data_bytes']) {
      if (r[k]) out.push(`${k}: ${r[k]}`);
    }
    if (r.slack_nonzero[0] || r.slack_nonzero[1]) out.push(`slack_nonzero: ${r.slack_nonzero}`);
    for (const [k, v] of Object.entries(r.by_label)) out.push(`${k} ${v.fields} (${v.blocks} blocks)`);
    return out.join('\n');
  }

  const api = { compare, loadLabels, describe, view };
  if (node && module.exports) module.exports = api;
  else root.CMGameCmp = api;
})(this);
