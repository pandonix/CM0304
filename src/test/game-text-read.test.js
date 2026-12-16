// W1-C read check: on the sampled calls of copy/game-oracle/w1c/222/reads.json
// (tools/game-oracle/w1c_readcheck.py: the original rerun alone with a read
// hook), each port reads no byte the original did not read. Reads inside
// the stream calls (W1-D's, stood in) are left out on both sides.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const F = require('../game/game-text-fixtures.js');
const GT = require('../game/game-text.js');

const file = path.join(F.dirOf('222'), 'reads.json');
const have = F.available('222') && fs.existsSync(file);
const why = have ? false : 'copy/game-oracle/w1c/222/reads.json not present (run tools/game-oracle/w1c_readcheck.py)';

function inside(ranges, a) {
  let lo = 0, hi = ranges.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const [x, y] = ranges[mid];
    if (a < x) hi = mid - 1; else if (a >= y) lo = mid + 1; else return true;
  }
  return false;
}

function check(doc, plantFunc) {
  const calls = doc.calls;
  const out = { checked: 0, extra: [] };
  F.replay('222', { reads: true, filter: meta => String(meta.ord) in calls }, (res) => {
    const want = calls[String(res.ord)].reads;
    out.checked++;
    let extra = 0;
    const first = [];
    for (const a of res.reads) {
      if (!inside(want, a)) { extra++; if (first.length < 4) first.push('0x' + a.toString(16)); }
    }
    if (extra) out.extra.push(`${res.func}#${res.ord}: ${extra} bytes (${first.join(' ')})`);
  });
  return out;
}

test('read check: no port reads more than the original', { skip: why, timeout: 1800000 }, () => {
  const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  console.log(`# sampled ${doc.result.sampled}, rerun ok ${doc.result.ok}, left out ${doc.result.bad.length}`);
  const r = check(doc);
  console.log(`# checked ${r.checked}, extra-read calls ${r.extra.length}`);
  for (const x of r.extra.slice(0, 20)) console.log('# ' + x);
  assert.ok(r.checked > 0);
  assert.strictEqual(r.extra.length, 0);
});

test('read check, reverse control: a planted extra read is reported', { skip: why, timeout: 1800000 }, () => {
  const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  // 0048c9c0 also reading a .data byte no text function reads
  const ords = Object.entries(doc.calls).filter(([, v]) => v.func === '0048c9c0').map(([k]) => k);
  if (!ords.length) return;
  const one = { result: doc.result, calls: { [ords[0]]: doc.calls[ords[0]] } };
  const orig = GT.PORTS[0x0048c9c0];
  GT.PORTS[0x0048c9c0] = (m, c, a, x) => { m.u8(0x00d09004); return orig(m, c, a, x); };
  let r;
  try { r = check(one); } finally { GT.PORTS[0x0048c9c0] = orig; }
  assert.strictEqual(r.extra.length, 1);
});
