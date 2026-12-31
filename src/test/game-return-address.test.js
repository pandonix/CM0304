// The return addresses that calls leave on the stack (game-mem.js
// returnAddress, written by game-rules-base.js at / vat): found in the user's
// exe when the running function has one such call, and only then. Later code of
// the original copies stack bytes it never wrote, so they reach the heap.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const GM = require('../game/game-mem.js');
const { Runtime } = require('../game/game-rt.js');
const B = require('../game/game-rules-base.js');

let skip = false;
try { GM.readExe(); } catch (e) { skip = 'no exe'; }
const END = 0xffffffff;

test('one call to an address: what follows it', { skip }, () => {
  assert.strictEqual(GM.returnAddress(0x00723690, 0x00723610, 0, 0x007236d0), 0x007236c4);
});
test('one call through a slot (long and short displacement)', { skip }, () => {
  assert.strictEqual(GM.returnAddress(0x00723440, null, 0xa4, 0x00723610), 0x007234b0);
  assert.strictEqual(GM.returnAddress(0x00723690, null, 0x24, 0x007236d0), 0x007236ae);
});
test('several such calls, or none: 0', { skip }, () => {
  assert.strictEqual(GM.returnAddress(0x00723610, 0x00723440, 0, 0x00723690), 0);
  assert.strictEqual(GM.returnAddress(0x0075bb10, null, 8, 0x0075bc60), 0);
  assert.strictEqual(GM.returnAddress(0x00723690, 0x00723440, 0, 0x007236d0), 0);
});
test('a realloc tried again when there was no memory counts once', { skip }, () => {
  assert.strictEqual(GM.returnAddress(0x0045c8a0, 0x00a3ff4c, 0, 0x0045c910), 0x0045c8c8);
  assert.strictEqual(GM.returnAddress(0x0045c8a0, 0x00973fe0, 0, 0x0045c910), 0x0045c8de);
});
test('casts are told apart by the class', { skip }, () => {
  assert.strictEqual(GM.returnAddress(0x00723440, 0x00a40114, 0, 0x00723610), 0);
  assert.strictEqual(GM.returnAddress(0x00723440, 0x00a40114, 0, 0x00723610, 0x00d1f900), 0x00723534);
  assert.strictEqual(GM.returnAddress(0x00723440, 0x00a40114, 0, 0x00723610, 0x00d1f8c4), 0x007235a0);
});
test('the search ends with the function: at `end`, or at the filling after it', { skip }, () => {
  assert.strictEqual(GM.returnAddress(0x00723690, 0x00723610, 0, 0x007236b0), 0);
  assert.strictEqual(GM.returnAddress(0x00723440, 0x00723610, 0, END), 0);
  assert.strictEqual(GM.returnAddress(0x0045c8a0, 0x00a3ff4c, 0, 0x0045cc90), 0x0045c8c8);   // two bytes of it, then a function nobody ported
});

// a runtime where 00723690 calls 00723610 at `sp` below its own
function run(below, caller = 0x00723690) {
  const m = new GM.GameMem({ heapBytes: 1 << 16 });
  m.addSegment(GM.STACK, new Uint8Array(0x10000));
  const R = new Runtime(m, null, GM.STACK + 0x8000);
  let slot = null;
  R.register({
    0x00723610: Q => { slot = Q.sp; return 7; },
    [caller]: Q => B.at(Q, Q.sp - below, 0x00723610, 0, 0x11, 0x22),
  });
  m.w32(R.sp - below, 0x55555555);
  assert.strictEqual(R.call(caller, 0), 7);
  assert.strictEqual(slot, R.sp - below);
  assert.strictEqual(m.u32(slot + 4), 0x11);
  assert.strictEqual(R.fn, 0);
  return m.u32(slot);
}
test('a call leaves it in the slot of the callee', { skip }, () => assert.strictEqual(run(0x14), 0x007236c4));
test('a function without that call leaves the slot as it was', { skip }, () => assert.strictEqual(run(0x14, 0x0075bb10), 0x55555555));
test('a jump (the same slot) keeps the address that is there', { skip }, () => assert.strictEqual(run(0), 0x55555555));
