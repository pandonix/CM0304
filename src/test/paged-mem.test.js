// The shadow harness's PagedMem (src/io/shadow-run.js, also used by
// tools/match-oracle/tick-run.js) is one heap however many views
// (Object.create(m)) a port stacks on it, as Mem is (P3-FX1): a view of a
// view allocates from the same heap end and sizes, and the heap end the
// shadow compares is the one every view moved (P3-FX2).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { PagedMem, Worker } = require('../io/shadow-run.js');
const { PORTS } = require('./ports.js');

const PAGE = 4096;
const HEAP = 0x10000000;

// Pages HEAP.. HEAP + n pages, zero, as the original saw them.
function pages(n, first = HEAP >>> 12) {
  const base = new Map();
  for (let i = 0; i < n; i++) base.set(first + i, new Uint8Array(PAGE));
  return base;
}

// A view like the ports' frame overlays: own byte functions for a few local
// addresses, everything else forwarded to the memory below.
function overlay(m, lo, n) {
  const local = new Uint8Array(n);
  const v = Object.create(m);
  const mine = a => (a >>> 0) >= lo && (a >>> 0) < lo + n;
  v.u8 = a => (mine(a) ? local[(a >>> 0) - lo] : m.u8(a));
  v.w8 = (a, x) => { if (mine(a)) local[(a >>> 0) - lo] = x & 0xff; else m.w8(a, x); };
  return v;
}

test('PagedMem views and views of views share the heap end', () => {
  const m = new PagedMem(pages(1), HEAP + 0x100, []);
  const v = Object.create(m);
  const vv = Object.create(v);
  const ov = overlay(vv, 0xfffff000, 16);
  assert.strictEqual(v.malloc(16), HEAP + 0x100);
  assert.strictEqual(m.malloc(16), HEAP + 0x110);
  assert.strictEqual(vv.malloc(1), HEAP + 0x120);
  assert.strictEqual(ov.malloc(17), HEAP + 0x130);
  assert.strictEqual(m.alloc(0), HEAP + 0x150);
  for (const x of [m, v, vv, ov]) assert.strictEqual(x.brk, HEAP + 0x160);
  for (const x of [v, vv, ov]) {
    assert.ok(!Object.prototype.hasOwnProperty.call(x, 'brk'), 'a view must not get its own heap end');
    assert.ok(!Object.prototype.hasOwnProperty.call(x, 'sizes'));
  }
  assert.strictEqual(m.sizes.get(HEAP + 0x130), 17);
  assert.strictEqual(ov.sizes, m.sizes);
});

test('PagedMem realloc through a view copies by the shared sizes', () => {
  const m = new PagedMem(pages(1), HEAP + 0x40, [[HEAP, 8]]);
  for (let i = 0; i < 8; i++) m.w8(HEAP + i, i + 1);
  const v = Object.create(Object.create(m));
  const q = v.realloc(HEAP, 20);
  assert.strictEqual(q, HEAP + 0x40);
  for (let i = 0; i < 8; i++) assert.strictEqual(m.u8(q + i), i + 1);
  assert.strictEqual(m.sizes.get(q), 20);
  const r = m.realloc(q, 4);
  assert.strictEqual(r, HEAP + 0x60);
  assert.strictEqual(v.u32(r), 0x04030201);
  assert.strictEqual(v.realloc(0, 3), HEAP + 0x70);
  assert.strictEqual(m.brk, HEAP + 0x80);
  // the writes landed in the one dirty map
  assert.strictEqual(v.dirty, m.dirty);
});

test('assigning brk or sizes through a PagedMem view sets the one heap', () => {
  const m = new PagedMem(pages(1), HEAP, []);
  const v = Object.create(Object.create(m));
  v.brk = HEAP + 0x80;
  assert.strictEqual(m.brk, HEAP + 0x80);
  assert.strictEqual(m.malloc(1), HEAP + 0x80);
  v.sizes = new Map([[HEAP, 0x30]]);
  assert.strictEqual(m.sizes.get(HEAP), 0x30);
  assert.strictEqual(m.realloc(HEAP, 0x10), HEAP + 0x90);
  assert.strictEqual(m.brk, HEAP + 0xa0);
});

test('two PagedMems keep separate heaps', () => {
  const a = new PagedMem(pages(1), HEAP, []), b = new PagedMem(pages(1), HEAP, []);
  a.malloc(16);
  assert.strictEqual(Object.create(b).malloc(16), HEAP);
  assert.strictEqual(a.brk, HEAP + 0x10);
  assert.strictEqual(b.brk, HEAP + 0x10);
});

// End to end through the shadow worker: a port that allocates through a
// view of a view must report the heap end the original reached.
test('shadow check sees the heap end a port moved through a view of a view', () => {
  const FN = 'fx2-view-alloc';
  PORTS[FN] = (m, ecx) => {
    const frame = overlay(Object.create(m), 0xfffff000, 16);
    const p = Object.create(frame).malloc(0x20);
    m.w32(ecx, p);
    m.malloc(4);
    return p;
  };
  try {
    const w = new Worker(null);
    const out = [];
    w.emit = o => out.push(o);
    const h = { id: 1, fn: FN, ecx: HEAP, args: [], kind: 'u32', eax: HEAP + 0x100,
      brk: HEAP + 0x100, brk_after: HEAP + 0x130, sizes: [], pages: [HEAP >>> 12] };
    const post = new Uint8Array(4);
    new DataView(post.buffer).setUint32(0, HEAP + 0x100, true);
    w.check(h, [[HEAP, post]]);
    assert.deepStrictEqual(out, []);
    assert.strictEqual(w.stats.ok, 1);
    assert.strictEqual(w.stats.mismatches, 0);
  } finally {
    delete PORTS[FN];
  }
});
