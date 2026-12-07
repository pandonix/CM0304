// Function-level comparison with the original cm0304.exe (plan section 5.2).
//
// Fixtures come from tools/match-oracle/gen_fixtures.py, which runs the
// original functions in Unicorn. Each case starts from the same memory (the
// group's heap world and the exe's pristine globals), applies the same
// writes, makes the same calls, and must produce the same return values and
// exactly the same bytes, including memory allocated while running.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { Mem } = require('../core/mem.js');
const { PORTS } = require('./ports.js');

const DIR = path.resolve(__dirname, '../../copy/fixtures/match');
const PAGE = 4096;
const hex = n => '0x' + (n >>> 0).toString(16);

// A Mem that records which 4 KB pages (absolute page numbers) the port
// writes, so each case restores and compares only those pages plus the
// ones the original changed.
class TrackedMem extends Mem {
  constructor(base, size) { super(base, size); this.dirty = new Set(); }
  mark(a, n) { this.dirty.add((a >>> 0) >>> 12); this.dirty.add(((a >>> 0) + n - 1) >>> 12); }
  w8(a, v) { this.mark(a, 1); super.w8(a, v); }
  w16(a, v) { this.mark(a, 2); super.w16(a, v); }
  w32(a, v) { this.mark(a, 4); super.w32(a, v); }
}

const images = new Map();
function image(file) {
  if (!images.has(file)) images.set(file, new Uint8Array(fs.readFileSync(path.join(DIR, file))));
  return images.get(file);
}

// A doc may keep its world in a shared file (call samples of
// tools/match-oracle/trace_match.py: one world per epoch, cases per batch).
function resolve(doc, file) {
  if (!doc.world_ref) return doc;
  const w = JSON.parse(fs.readFileSync(path.resolve(path.dirname(file), '..', doc.world_ref), 'utf8'));
  return { ...w, ...doc, world: w.world, group: doc.group };
}

function setup(doc) {
  const world = zlib.gunzipSync(Buffer.from(doc.world, 'base64'));
  const m = new TrackedMem(doc.heap_base, doc.heap_size);
  m.bytes.set(world);
  m.brk = doc.heap_base + world.length;
  // The globals as the world left them: the image file plus the changes
  // the world's construction made.
  const pristine = image(doc.image_file).slice();
  for (const [addr, hx] of doc.image_changes || []) pristine.set(Buffer.from(hx, 'hex'), addr - doc.image_base);
  const img = m.addSegment(doc.image_base, pristine.slice());
  // Real-match traces keep calls whose arguments point into the caller's
  // stack frame: the stack is a zeroed segment, each case writes the bytes
  // it needs.
  const stack = doc.stack ? m.addSegment(doc.stack[0], new Uint8Array(doc.stack[1])) : null;
  // The page as it is before any case runs.
  const reference = page => {
    const a = page * PAGE;
    if (a >= m.heap.base && a < m.heap.end) {
      const o = a - m.heap.base, out = new Uint8Array(PAGE);
      out.set(world.subarray(o, Math.min(o + PAGE, world.length)));
      return out;
    }
    if (a >= img.base && a < img.end) return pristine.subarray(a - img.base, a - img.base + PAGE);
    if (stack && a >= stack.base && a < stack.end) return new Uint8Array(PAGE);
    throw new Error('page outside tracked memory: ' + hex(a));
  };
  return { m, world, reference, worldSizes: new Map(doc.sizes) };
}

function pageView(m, page) {
  const s = m.seg(page * PAGE, PAGE);
  const o = page * PAGE - s.base;
  return s.bytes.subarray(o, o + PAGE);
}

function runGroup(file) {
  const doc = resolve(JSON.parse(fs.readFileSync(file, 'utf8')), file);
  assert.strictEqual(doc.format, 2, `${file}: regenerate fixtures (format ${doc.format})`);
  const { m, world, reference, worldSizes } = setup(doc);
  const stats = { cases: 0, calls: 0, fns: new Set() };
  doc.cases.forEach((c, ci) => {
    for (const p of m.dirty) pageView(m, p).set(reference(p));
    m.dirty.clear();
    // Real-match traces: a case may start after allocations the world does
    // not hold (its heap end and the new blocks' sizes come with the case).
    m.brk = c.brk !== undefined ? c.brk : doc.heap_base + world.length;
    m.sizes = new Map(worldSizes);
    for (const [a, n] of c.sizes || []) m.sizes.set(a, n);
    // Expected bytes per page: reference + writes + the original's changes.
    const expected = new Map();
    const touch = (addr, hx, isWrite) => {
      const b = Buffer.from(hx, 'hex');
      for (let k = 0; k < b.length; k++) {
        const a = addr + k, p = a >>> 12;
        if (!expected.has(p)) expected.set(p, Uint8Array.from(reference(p)));
        expected.get(p)[a & (PAGE - 1)] = b[k];
        if (isWrite) { m.dirty.add(p); pageView(m, p)[a & (PAGE - 1)] = b[k]; }
      }
    };
    for (const [addr, hx] of c.writes) touch(addr, hx, true);
    for (const [addr, hx] of c.changes) touch(addr, hx, false);
    for (const p of expected.keys()) m.dirty.add(p);
    c.calls.forEach((call, k) => {
      const port = PORTS[call.fn];
      assert.ok(port, `no port registered for ${call.fn}`);
      const got = port(m, call.ecx, call.args);
      if (call.ret !== null) {
        const norm = call.ret < 0 ? (got | 0) : (got >>> 0);
        assert.strictEqual(norm, call.ret,
          `${doc.group} case ${ci} call ${k} ${call.fn}(${call.args.map(hex)}) returned ${got}, original ${call.ret}`);
      }
      stats.calls++;
      stats.fns.add(call.fn);
    });
    for (const p of m.dirty) {
      const want = expected.get(p) || reference(p);
      const got = pageView(m, p);
      if (Buffer.compare(got, want) !== 0) {
        let i = 0;
        while (got[i] === want[i]) i++;
        assert.fail(`${doc.group} case ${ci}: memory differs at ${hex(p * PAGE + i)} port=${got[i]} original=${want[i]}`);
      }
    }
    stats.cases++;
  });
  return stats;
}

const files = fs.existsSync(DIR) ? fs.readdirSync(DIR).filter(f => /^m\d+-.*\.json$/.test(f)).sort() : [];
if (!files.length) {
  test('oracle fixtures', { skip: 'missing original fixtures: run tools/match-oracle/gen_fixtures.py' }, () => {});
}
for (const f of files) {
  test(`matches original: ${f}`, () => {
    const st = runGroup(path.join(DIR, f));
    assert.ok(st.cases > 0);
  });
}

module.exports = { runGroup };
