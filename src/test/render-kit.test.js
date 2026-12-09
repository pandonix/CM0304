// Squad kit colours (src/render/icons.js squadKit): create_squad 00964720
// takes number / fill / trim from the club kit and swaps an unreadable
// number for white (blue family 008d15c0, red family 008d1750).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const I = require('../render/icons.js');

test('kit: plain colours pass through', () => {
  assert.deepStrictEqual(I.squadKit({ foreground: 0xffffffff, background: 0xffe00000, trim: 0xff000000 }),
    { text: 0xffffffff, fill: 0xffe00000, outline: 0xff000000 });
});

test('kit: missing colours fall back to white on blue, black trim', () => {
  assert.deepStrictEqual(I.squadKit({}), { text: 0xffffffff, fill: 0xff0030a0, outline: 0xff000000 });
});

test('kit: blue number on black fill becomes white, outline keeps the old number', () => {
  const k = I.squadKit({ foreground: 0xff0030a0, background: 0xff000000, trim: 0xff000000 });
  assert.strictEqual(k.text, 0xffffffff);
  assert.strictEqual(k.outline, 0xff0030a0);
});

test('kit: red number on blue fill becomes white; a distinct trim stays', () => {
  const k = I.squadKit({ foreground: 0xffe00000, background: 0xff002080, trim: 0xffffff00 });
  assert.strictEqual(k.text, 0xffffffff);
  assert.strictEqual(k.outline, 0xffffff00);
});

test('kit: palette match is within 99 of a listed word', () => {
  assert.ok(I.near(0xff0030a0 + 99, I.PALETTE.blues));
  assert.ok(!I.near(0xff0030a0 + 100 + 0x10000, I.PALETTE.blues));
});
