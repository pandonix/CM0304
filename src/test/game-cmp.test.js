// W1-A: the JS whole-game comparator (src/game/game-cmp.js) on the
// oracle's loaded state: a state against itself is equal; planted faults
// are reported with the right label and offset; and on the Python side's
// planted state (tools/game-oracle/w1a_export.py) the JS report equals
// heapmap_cmp.compare's, field for field.
//
// Reads copy/game-oracle/w1a/{loaded,labels,planted}-<save>.cmgs and
// planted-<save>-py.json (save-derived, not in git); skipped when absent.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const GS = require('../game/game-state.js');
const { compare, loadLabels } = require('../game/game-cmp.js');
const { GameMem, capacity, HEAP_BASE, DATA_LO } = require('../game/game-mem.js');

const SAVE = process.env.GAME_SAVE || '222';
const W1A = path.join(__dirname, '..', '..', 'copy', 'game-oracle', 'w1a');
const F = name => path.join(W1A, name);
const have = ['loaded', 'labels', 'planted'].every(k => fs.existsSync(F(`${k}-${SAVE}.cmgs`)))
  && fs.existsSync(F(`planted-${SAVE}-py.json`));
const skip = !have && 'no copy/game-oracle/w1a (tools/game-oracle/w1a_export.py)';

let cache = null;
function load() {
  if (cache) return cache;
  const ref = GS.readState(F(`loaded-${SAVE}.cmgs`));
  const labels = loadLabels(GS.decode(new Uint8Array(fs.readFileSync(F(`labels-${SAVE}.cmgs`)))));
  cache = { ref, labels };
  return cache;
}

// a copy of a state whose heap/.data/allocator can be changed
function clone(st) {
  const out = GS.emptyState();
  for (const r of GS.REGIONS) {
    const g = st.regions[r];
    out.regions[r] = { lo: g.lo, buf: g.buf.slice(0, g.len), len: g.len };
  }
  out.sizes = new Map(st.sizes);
  out.free = new Map([...st.free].map(([k, v]) => [k, v.slice()]));
  out.brk = st.brk;
  return out;
}

test('a state against itself is equal (state and GameMem views)', { skip }, () => {
  const { ref, labels } = load();
  const r = compare(ref, ref, { labels });
  assert.strictEqual(r.equal, true);
  assert.strictEqual(r.dead_bytes_differ, 0);
  const m = GameMem.fromState(ref);
  const r2 = compare(ref, m, { labels });
  assert.strictEqual(r2.equal, true, 'GameMem built from the state compares equal');
});

test('planted faults are reported with the right label', { skip }, () => {
  const { ref, labels } = load();
  const b = clone(ref);
  const heap = b.regions.heap.buf;
  // a field byte in a CLUB pool slot
  let club = null;
  for (const [a, L] of labels.block) {
    if (L.kind !== 'pool' || L.stride !== 0x138) continue;
    const n = ref.sizes.get(a);
    for (let k = 0; k * 0x138 < n; k++) {
      if (labels.names[labels.slots[L.slot0 + k]] === 'CLUB') { club = a + k * 0x138; break; }
    }
    if (club) break;
  }
  assert.ok(club, 'a CLUB slot');
  heap[club + 0x5c - HEAP_BASE] ^= 0x40;
  // a field byte in a standalone object (vftable class)
  const fc = [...labels.block].find(([, L]) => L.name === 'FULL_CONTRACT')[0];
  heap[fc + 0x31 - HEAP_BASE] ^= 1;
  // nonzero slack in a TEAM_LAST_TACTICS (requested 0x4bc, capacity 0x4c0)
  const tlt = [...labels.block].find(([a, L]) => L.name === 'TEAM_LAST_TACTICS' && capacity(ref.sizes.get(a)) > ref.sizes.get(a))[0];
  heap[tlt + ref.sizes.get(tlt) + 1 - HEAP_BASE] = 5;
  // a block missing from the live list (freed in b)
  const gone = [...labels.block].find(([, L]) => L.name === 'STADIUM_CHOICE')[0];
  const n = b.sizes.get(gone);
  b.sizes.delete(gone);
  if (!b.free.has(capacity(n))) b.free.set(capacity(n), []);
  b.free.get(capacity(n)).push(gone);
  // a .data byte (the database's current date)
  b.regions.data.buf[0x00d54ec8 + 0xd4 - DATA_LO] ^= 1;
  // a byte of a freed block: dead, counted only
  const [, dl] = [...ref.free].find(([, l]) => l.length);
  heap[dl[0] + 8 - HEAP_BASE] ^= 0x80;
  const r = compare(ref, b, { labels });
  assert.strictEqual(r.equal, false);
  assert.strictEqual(r.live_bytes, 2);
  assert.deepStrictEqual(r.by_label.CLUB, { bytes: 1, blocks: 1, fields: '+0x5c:1' });
  assert.deepStrictEqual(r.by_label.FULL_CONTRACT, { bytes: 1, blocks: 1, fields: '+0x30:1' });
  assert.ok(r.first.some(x => x.includes('FULL_CONTRACT +0x31:')), 'byte offset in the first lines');
  assert.deepStrictEqual(r.slack_nonzero, [0, 1]);
  assert.strictEqual(r.slack_differs, 1);
  const so = ref.sizes.get(tlt) + 1;
  assert.ok(r.first.includes(`0x${(tlt + so).toString(16).padStart(8, '0')} TEAM_LAST_TACTICS slack +0x${so.toString(16)}: 00 != 05`),
    'slack line in the first lines');
  assert.strictEqual(r.blocks_only_a, 1);
  assert.strictEqual(r.blocks_only_b, 0);
  assert.strictEqual(r.data_bytes, 1);
  assert.ok(r.first.includes(`.data 0x00d54f9c: ${ref.regions.data.buf[0x00d54f9c - DATA_LO].toString(16).padStart(2, '0')} != ${b.regions.data.buf[0x00d54f9c - DATA_LO].toString(16).padStart(2, '0')}`));
  assert.ok(r.dead_bytes_differ >= 1);
  // the .data byte is not reported inside an ignore range
  const r2 = compare(ref, b, { labels, ignoreData: [[0x00d54f9c, 0x00d54f9d]] });
  assert.strictEqual(r2.data_bytes, 0);
});

// W2-SLK rule 3: slack is compared side against side, not against 0. The
// same nonzero slack on both sides is equal; one byte more on one side, or
// a different byte, is a difference.
test('slack: the same nonzero bytes on both sides are equal, any difference is not', { skip }, () => {
  const { ref, labels } = load();
  const tlt = [...labels.block].find(([a, L]) => L.name === 'TEAM_LAST_TACTICS' && capacity(ref.sizes.get(a)) > ref.sizes.get(a))[0];
  const at = tlt + ref.sizes.get(tlt) - HEAP_BASE;
  const a = clone(ref), b = clone(ref);
  a.regions.heap.buf[at] = 7;
  b.regions.heap.buf[at] = 7;
  const r = compare(a, b, { labels });
  assert.strictEqual(r.equal, true);
  assert.strictEqual(r.slack_differs, 0);
  assert.deepStrictEqual(r.slack_nonzero, [1, 1]);
  // one more slack byte on b only
  b.regions.heap.buf[at + 2] = 1;
  const r2 = compare(a, b, { labels });
  assert.strictEqual(r2.equal, false);
  assert.strictEqual(r2.slack_differs, 1);
  assert.deepStrictEqual(r2.slack_nonzero, [1, 1]);
  assert.strictEqual(r2.live_bytes, 0);
  // the same byte position, a different value
  b.regions.heap.buf[at + 2] = 0;
  b.regions.heap.buf[at] = 8;
  const r3 = compare(a, b, { labels });
  assert.strictEqual(r3.equal, false);
  assert.strictEqual(r3.slack_differs, 1);
  assert.ok(r3.first.some(x => x.includes('TEAM_LAST_TACTICS slack') && x.endsWith('07 != 08')), r3.first.join('|'));
});

test('the JS report equals the Python comparator\'s on the planted state', { skip }, () => {
  const { ref, labels } = load();
  const b = clone(ref);
  GS.applyRecord(b, GS.decode(new Uint8Array(fs.readFileSync(F(`planted-${SAVE}.cmgs`)))));
  const py = JSON.parse(fs.readFileSync(F(`planted-${SAVE}-py.json`), 'utf8'));
  const r = compare(ref, b, { labels });
  for (const k of ['blocks_only_a', 'blocks_only_b', 'size_differs', 'live_bytes', 'slack_nonzero', 'slack_differs',
    'dead_bytes_differ', 'data_bytes', 'equal', 'first']) {
    assert.deepStrictEqual(r[k], py.result[k], k);
  }
  assert.deepStrictEqual(JSON.stringify(r.by_label), JSON.stringify(py.result.by_label), 'by_label (order too)');
  assert.ok(py.clean_equal);
});
