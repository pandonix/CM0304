// W2b-REC3: the stack bytes that 0097abc0 (the shared empty node) and
// 0097ac50 (a STRING copied) leave below their entry esp. 0061acc0 builds a
// match record over such bytes and 007da9c0 copies the record whole, gaps
// included, into a live block, so they are game state. Values from the
// disassembly; the text effects are stubbed. No save data, no exe.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const GM = require('../game/game-mem.js');
const Text = require('../game/game-text.js');
const Link = require('../game/game-db-link.js');

const E = (GM.STACK + 0x8000) >>> 0;
function run(addr, regs, ...args) {
  const m = new GM.GameMem({ heapBytes: 1 << 16 });
  m.addSegment(GM.STACK, new Uint8Array(0x10000).fill(0xcc));
  const saved = Text.PORTS[addr];
  Text.PORTS[addr] = () => 0x77;
  let port;
  try { port = Link.textPorts()[addr]; } finally { Text.PORTS[addr] = saved; }
  assert.strictEqual(port({ m, sp: E, regs }, 0x5000, ...args), 0x77);
  return o => m.u32((E - o) >>> 0);
}
const NONE = 0xcccccccc;

test('0097ac50 leaves its frame and 0097abc0\'s below', () => {
  const at = run(0x0097ac50, { ebx: 0xb, esi: 0x51, edi: 0xd1 }, 0x6000);
  assert.deepStrictEqual([4, 8, 0xc, 0x10, 0x14, 0x18, 0x1c, 0x20, 0x24, 0x28, 0x2c, 0x30].map(at),
    [1, 0x00a88373, NONE, 0x5000, 0x51, 0x6000, 0x0097ac8f, 0xb, 0x5000, 0xd1, 0x5000, 0x0097abea]);
});

test('0097abc0 leaves its frame; an unknown register is not written', () => {
  const at = run(0x0097abc0, {});
  assert.deepStrictEqual([4, 8, 0xc, 0x10, 0x14, 0x18, 0x1c, 0x20, 0x24, 0x28, 0x2c].map(at),
    [0, 0x00a88348, NONE, 0x5000, NONE, 0x0097abea, 0xffffffff, 0x00a8fc1d, (E - 0xc) >>> 0, 0x5000, NONE]);
});

// W2C (docs/game-w2c.md section 28): a node shared by two STRINGs gets a text
// of its own (0097b4b0 -> 004b1710 -> 0047aff0 -> the pool's vf 0x10). The
// small-text pool's 009c6560 pushes the length, the old and the new text and
// calls 0047a710, which saves esi. 0069de10 later reads these bytes as a slot
// number that was never set (day 304 of 2004). Another pool: not written.
function shared(vf) {
  const m = new GM.GameMem({ heapBytes: 1 << 16 });
  m.addSegment(GM.STACK, new Uint8Array(0x10000).fill(0xcc));
  m.addSegment(0x00d4b000, new Uint8Array(0x1000));
  const pool = m.alloc(0x40), vt = m.alloc(0x40), old = m.alloc(0x14), made = m.alloc(0x14), a = m.alloc(0x20), b = m.alloc(0x20), list = m.alloc(0x10);
  m.w32(0x00d4bd14, pool); m.w32(pool, vt); m.w32(vt + 0x10, vf);
  m.w32(0x00d4bd1c, list); m.w32(list, pool);
  m.w16(old, 2); m.w16(old + 4, 3); m.w16(old + 6, 0x800); m.w32(old + 8, a);
  m.w32(made + 8, b);
  const saved = Text.PORTS[0x0097b4b0];
  Text.PORTS[0x0097b4b0] = () => made;
  let port;
  try { port = Link.textPorts()[0x0097b4b0]; } finally { Text.PORTS[0x0097b4b0] = saved; }
  port({ m, sp: E, regs: { ebx: 1, ebp: 2, esi: 3, edi: 4 } }, old, 0x6000, 2);
  // 0097b4b0's call at E - 0x18, 0047aff0's 0x28 below, the pool's 0x24 below
  return { at: o => m.u32((E - 0x64 - o) >>> 0), a, b, pool };
}

test('a shared node copied: what the small-text pool leaves on the stack', () => {
  const s = shared(0x009c6560);
  assert.deepStrictEqual([0, 4].map(s.at), [0x0047b024, s.a]);
  assert.deepStrictEqual([0x10, 0x14, 0x18, 0x1c, 0x20, 0x24].map(s.at), [2, 2, s.a, s.b, 0x009c65c0, s.pool]);
});

test('a shared node copied: another pool\'s copy is not written', () => {
  const s = shared(0x009c5f40);
  assert.deepStrictEqual([0x10, 0x14, 0x18, 0x1c, 0x20, 0x24].map(s.at), [2, NONE, NONE, NONE, NONE, NONE]);
});
