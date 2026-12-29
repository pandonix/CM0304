// W1-X3 (docs/game-heap.md section 43): the 0097cbb0 text-frame adapter
// (game-db-link.js) takes the STRING node's state only where the original
// reads it. For an empty text 0097b4b0 returns before it touches the node,
// so the adapter must not read the node's fields or its pool: with the
// node 0 those reads are out of range. The text effect (W1-C) is stubbed
// here; the check is on the adapter and the frame it writes. No save data,
// no exe.
'use strict';
const test = require('node:test');
const assert = require('node:assert');

const GM = require('../game/game-mem.js');
const Text = require('../game/game-text.js');
const Link = require('../game/game-db-link.js');

const u32 = v => v >>> 0;

// the adapter for 0097cbb0 with the effect stubbed; reads through m.read logged
function setup() {
  const m = new GM.GameMem({ heapBytes: 1 << 16 });
  m.addSegment(GM.STACK, new Uint8Array(0x10000));
  const s = m.alloc(0xc), text = m.alloc(4);
  m.w32(u32(s + 4), 0);          // the STRING's node: 0
  m.w8(text, 0);                 // the empty text
  const calls = [];
  const saved = Text.PORTS[0x0097cbb0];
  Text.PORTS[0x0097cbb0] = (_m, c, [t]) => { calls.push([u32(c), u32(t)]); };
  let port;
  try { port = Link.textPorts()[0x0097cbb0]; } finally { Text.PORTS[0x0097cbb0] = saved; }
  const reads = [];
  const read = m.read.bind(m);
  m.read = (a, n) => { reads.push(u32(a)); return read(a, n); };
  const R = { m, sp: u32(GM.STACK + 0x8000), regs: { ebx: 0x11223344, esi: 0x55, edi: 0x66 } };
  return { m, s, text, calls, reads, R, port };
}

test('0097cbb0 adapter: an empty text with the node 0 reads no node state', () => {
  const { m, s, text, calls, reads, R, port } = setup();
  const E = R.sp;
  port(R, s, text);
  assert.deepStrictEqual(calls, [[s, text]]);
  // only the text and, after the effect, the STRING's node slot
  assert.deepStrictEqual([...new Set(reads)].sort(), [text, u32(s + 4)].sort());
  // the frame: ebx, esi saved; edi, the length 0, the text, return 0097cbf7;
  // 0097b4b0's two saves (esi = s, edi); it takes its two arguments, so the
  // pool's vf +8 (return 0097cc04) goes over the length
  assert.strictEqual(m.u32(u32(E - 4)), 0x11223344);
  assert.strictEqual(m.u32(u32(E - 8)), 0x55);
  assert.strictEqual(m.u32(u32(E - 0xc)), 0x66);
  assert.strictEqual(m.u32(u32(E - 0x10)), 0x0097cc04);
  assert.strictEqual(m.u32(u32(E - 0x14)), text);
  assert.strictEqual(m.u32(u32(E - 0x18)), 0x0097cbf7);
  assert.strictEqual(m.u32(u32(E - 0x1c)), s);
  assert.strictEqual(m.u32(u32(E - 0x20)), 0x66);
});

test('0097cbb0 adapter: "-" with the node 0 reads no node state', () => {
  const { m, s, text, calls, reads, R, port } = setup();
  m.w8(text, 0x2d); m.w8(u32(text + 1), 0);
  const E = R.sp;
  port(R, s, text);
  assert.deepStrictEqual(calls, [[s, text]]);
  assert.ok(reads.every(a => a === text || a === u32(text + 1) || a === u32(s + 4)));
  assert.strictEqual(m.u32(u32(E - 0xc)), 0x00eedc54);
  assert.strictEqual(m.u32(u32(E - 0x10)), 0x0097cbd8);
});
