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
