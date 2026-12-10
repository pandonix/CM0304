// Mem's allocator is one heap however many views (Object.create(m)) a port
// stacks on it: a view of a view allocates, reallocates and frees from the
// same heap end and sizes as the memory itself (P3-FX1).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { Mem } = require('../core/mem.js');

const BASE = 0x10000000;

// A view like the ports' frame overlays: its own byte functions for a few
// local addresses, everything else forwarded to the memory below.
function overlay(m, lo, n) {
  const local = new Uint8Array(n);
  const v = Object.create(m);
  const mine = a => (a >>> 0) >= lo && (a >>> 0) < lo + n;
  v.u8 = a => (mine(a) ? local[(a >>> 0) - lo] : m.u8(a));
  v.w8 = (a, x) => { if (mine(a)) local[(a >>> 0) - lo] = x & 0xff; else m.w8(a, x); };
  return { v, local };
}

test('views and views of views share the heap end', () => {
  const m = new Mem(BASE, 0x10000);
  const v = Object.create(m);
  const vv = Object.create(v);
  const { v: ov } = overlay(vv, 0xfffff000, 16);
  assert.strictEqual(v.malloc(16), BASE);
  assert.strictEqual(m.malloc(16), BASE + 0x10);
  assert.strictEqual(vv.malloc(1), BASE + 0x20);
  assert.strictEqual(ov.malloc(17), BASE + 0x30);
  assert.strictEqual(m.alloc(0), BASE + 0x50);
  for (const x of [m, v, vv, ov]) assert.strictEqual(x.brk, BASE + 0x60);
  for (const x of [v, vv, ov]) {
    assert.ok(!Object.prototype.hasOwnProperty.call(x, 'brk'), 'a view must not get its own heap end');
    assert.ok(!Object.prototype.hasOwnProperty.call(x, 'sizes'));
  }
  assert.strictEqual(m.sizes.get(BASE + 0x30), 17);
  assert.strictEqual(ov.sizes, m.sizes);
});

test('calloc-style allocation through a view writes the shared heap', () => {
  const m = new Mem(BASE, 0x1000);
  const { v } = overlay(Object.create(m), 0xfffff000, 4);
  const p = v.malloc(24);
  v.fill(p, 24, 0xab);
  for (let i = 0; i < 24; i++) assert.strictEqual(m.u8(p + i), 0xab);
  v.fill(p, 24, 0);
  assert.strictEqual(m.u32(p + 20), 0);
  assert.strictEqual(m.malloc(4), p + 32);
});

test('realloc through a view copies by the shared sizes and moves the shared end', () => {
  const m = new Mem(BASE, 0x1000);
  const v = Object.create(Object.create(m));
  const p = m.malloc(8);
  for (let i = 0; i < 8; i++) m.w8(p + i, i + 1);
  const q = v.realloc(p, 20);
  assert.strictEqual(q, BASE + 0x10);
  for (let i = 0; i < 8; i++) assert.strictEqual(m.u8(q + i), i + 1);
  assert.strictEqual(m.sizes.get(q), 20);
  const r = m.realloc(q, 4);
  assert.strictEqual(r, BASE + 0x30);
  assert.strictEqual(m.u32(r), 0x04030201);
  assert.strictEqual(v.realloc(0, 3), BASE + 0x40);
  v.free(r);
  m.free(q);
  assert.strictEqual(v.malloc(1), BASE + 0x50);
  assert.strictEqual(m.brk, BASE + 0x60);
});

test('assigning brk or sizes through any view sets the one heap', () => {
  const m = Mem.from(BASE, new Uint8Array(0x30), 0x100);
  assert.strictEqual(m.brk, BASE + 0x30);
  const v = Object.create(Object.create(m));
  v.brk = BASE + 0x80;
  assert.strictEqual(m.brk, BASE + 0x80);
  assert.strictEqual(m.malloc(1), BASE + 0x80);
  v.sizes = new Map([[BASE, 0x30]]);
  assert.strictEqual(m.sizes.get(BASE), 0x30);
  assert.strictEqual(m.realloc(BASE, 0x10), BASE + 0x90);
  assert.throws(() => v.malloc(0x100), RangeError);
  assert.strictEqual(m.brk, BASE + 0xa0);
});

test('two Mems keep separate heaps', () => {
  const a = new Mem(BASE, 0x100), b = new Mem(BASE, 0x100);
  a.malloc(16);
  assert.strictEqual(Object.create(b).malloc(16), BASE);
  assert.strictEqual(a.brk, BASE + 0x10);
});
