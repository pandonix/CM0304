// The esp at which our ports enter their callees (docs/game-w2c.md section
// 25): the first passes of the main loop on day 253 of 2003 run by our ports, each
// entry of the listed functions compared with the esp the original had at
// the same call (tools/game-oracle/w2c_esp.js). A callee entered at another
// esp leaves its dead words elsewhere, and messages copy such bytes to the
// heap: a difference that shows only passes later, if at all.
//  - every listed function is called as often, and at the same esp;
//  - a wrong esp planted in one port is reported.
// Skipped without the recording and the original's entries (copy/, not in
// git): made by w2c_esp.sh with `keep`, then w2c_esp.js cut.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const ROOT = path.join(__dirname, '..', '..');
const SRC = path.join(ROOT, 'src');
const DIR = path.join(ROOT, 'copy', 'game-oracle', 'w2c');
const SAVE = 'new-d253', PASSES = 4;
const FILE = process.env.ESP_ENTRIES || path.join(DIR, 'esp', `${SAVE}-p${PASSES}.gz`);
const ESP = require(path.join(ROOT, 'tools', 'game-oracle', 'w2c_esp.js'));
const skip = [FILE, path.join(DIR, 'season', SAVE, 'index.json')].filter(f => !fs.existsSync(f)).map(f => 'no ' + f)[0] || false;

// the port that gets a wrong esp in the planted run
const PLANT = 0x007d9b40;
let planted = false, log = [], orig = null, fns = null;

if (!skip) {
  const b = zlib.gunzipSync(fs.readFileSync(FILE));
  orig = new Uint32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
  fns = new Set();
  for (let i = 0; i < orig.length; i += ESP.W) fns.add(orig[i]);
  const rec = new Uint32Array(ESP.W);
  ESP.hookRuntime(SRC, () => { log.push(rec.slice()); return [log[log.length - 1], 0]; });
  // the planted port's entry is logged as it is, then it runs 4 lower
  const proto = require('../game/game-rt.js').Runtime.prototype, port = proto.port;
  proto.port = function (fn) {
    const f = port.call(this, fn);
    if (!planted || fn !== PLANT) return f;
    return function (R, ...x) {
      const sp = R.sp;
      R.sp = (sp - 4) >>> 0;
      try { return f.call(this, R, ...x); } finally { R.sp = sp; }
    };
  };
}

function run() {
  log = [];
  const CHAIN = require(path.join(ROOT, 'tools', 'game-oracle', 'w2b_chain.js'));
  const r = CHAIN.run(SAVE, { stepsDir: path.join(DIR, 'season'), src: SRC, first: 1, passes: PASSES }).rows;
  const some = log.filter(x => fns.has(x[0])), ours = new Uint32Array(some.length * ESP.W);
  some.forEach((x, i) => ours.set(x, i * ESP.W));
  return { rows: r, cmp: ESP.compare(orig, ours) };
}
const hex = x => [...x].map(([k, n]) => k.split(' ').map((v, i) => (i < 2 ? (+v).toString(16) : v)).join(' ') + ' x' + n).join('; ');

test('every listed function is entered at the original\'s esp', { skip }, () => {
  const { rows, cmp } = run();
  assert.ok(rows.every(r => /^ok/.test(r.status)), JSON.stringify(rows).slice(0, 300));
  assert.strictEqual(cmp.st.onlyOrig + cmp.st.onlyOurs, 0, JSON.stringify(cmp.st));
  assert.strictEqual(hex(cmp.bad), '');
  assert.strictEqual(cmp.same, orig.length / ESP.W);
});

test('a wrong esp in one port is reported', { skip }, () => {
  planted = true;
  try {
    const { cmp } = run();
    assert.ok([...cmp.bad.keys()].some(k => k.endsWith(' -4')), 'no call 4 bytes lower');
  } finally { planted = false; }
});
