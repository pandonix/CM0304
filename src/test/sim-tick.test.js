// One tick of the match loop MATCH::simulate (008e3100) against the original
// (P3-T1). The fixtures t4-p3sim2-*.json come from
// tools/match-oracle/groups_p3sim2.py: real match states at the loop head,
// one world per file, each case one call of simulate (mode 0, or the
// driver's mode 5 stopped after the tick) on a varied copy of the state.
//
// Each case must give the original's return value and exactly its bytes
// (heap, globals, allocations). A case whose run reaches code the port
// marks as not ported yet (simulate.js NotPorted) is counted apart and the
// file is reported as TODO, not as a failure; every other difference fails.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { Mem } = require('../core/mem.js');
const { tick, notPorted } = require('./ports-p3sim2.js');

const DIR = path.resolve(__dirname, '../../copy/fixtures/match');
const PAGE = 4096;
const hex = n => '0x' + (n >>> 0).toString(16);

class TrackedMem extends Mem {
  constructor(base, size) { super(base, size); this.dirty = new Set(); }
  mark(a, n) { this.dirty.add((a >>> 0) >>> 12); this.dirty.add(((a >>> 0) + n - 1) >>> 12); }
  w8(a, v) { this.mark(a, 1); super.w8(a, v); }
  w16(a, v) { this.mark(a, 2); super.w16(a, v); }
  w32(a, v) { this.mark(a, 4); super.w32(a, v); }
}

function pageView(m, page) {
  const s = m.seg(page * PAGE, PAGE);
  const o = page * PAGE - s.base;
  return s.bytes.subarray(o, o + PAGE);
}

function runFile(file) {
  const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.strictEqual(doc.format, 2, `${file}: regenerate fixtures (format ${doc.format})`);
  const world = zlib.gunzipSync(Buffer.from(doc.world, 'base64'));
  const m = new TrackedMem(doc.heap_base, doc.heap_size);
  m.bytes.set(world);
  const pristine = new Uint8Array(fs.readFileSync(path.join(DIR, doc.image_file)));
  for (const [addr, hx] of doc.image_changes || []) pristine.set(Buffer.from(hx, 'hex'), addr - doc.image_base);
  const img = m.addSegment(doc.image_base, pristine.slice());
  const reference = page => {
    const a = page * PAGE;
    if (a >= m.heap.base && a < m.heap.end) {
      const o = a - m.heap.base, out = new Uint8Array(PAGE);
      out.set(world.subarray(o, Math.min(o + PAGE, world.length)));
      return out;
    }
    if (a >= img.base && a < img.end) return pristine.subarray(a - img.base, a - img.base + PAGE);
    throw new Error('page outside tracked memory: ' + hex(a));
  };
  const worldSizes = new Map(doc.sizes);
  const st = { ok: 0, notPorted: 0, failed: [], notPortedWhy: new Map(), kinds: {} };
  doc.cases.forEach((c, ci) => {
    for (const p of m.dirty) pageView(m, p).set(reference(p));
    m.dirty.clear();
    m.brk = c.brk !== undefined ? c.brk : doc.heap_base + world.length;
    m.sizes = new Map(worldSizes);
    for (const [a, n] of c.sizes || []) m.sizes.set(a, n);
    delete m.hooks.randLog;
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
    const kind = c.kind || '?';
    const ks = st.kinds[kind] || (st.kinds[kind] = { ok: 0, notPorted: 0, failed: 0 });
    let why = null;
    try {
      for (const call of c.calls) {
        if (call.fn !== '008e3100') throw new Error(`unexpected call ${call.fn}`);
        const got = tick(m, call.ecx, call.args);
        if (call.ret !== null) {
          const norm = call.ret < 0 ? (got | 0) : (got >>> 0);
          if (norm !== call.ret) { why = `returned ${got}, original ${call.ret}`; break; }
        }
      }
    } catch (e) {
      if (notPorted(e)) {
        st.notPorted++; ks.notPorted++;
        const k = String(e.message).slice(0, 90);
        st.notPortedWhy.set(k, (st.notPortedWhy.get(k) || 0) + 1);
        return;
      }
      why = `threw ${String(e && e.stack || e).split('\n').slice(0, 3).join(' | ')}`;
    }
    if (!why) {
      for (const p of [...m.dirty].sort((a, b) => a - b)) {
        const want = expected.get(p) || reference(p);
        const got = pageView(m, p);
        if (Buffer.compare(got, want) !== 0) {
          let i = 0;
          while (got[i] === want[i]) i++;
          why = `memory differs at ${hex(p * PAGE + i)} port=${got[i]} original=${want[i]}`;
          break;
        }
      }
    }
    if (why) { st.failed.push(`case ${ci} (${kind}, args ${c.calls[0].args.map(a => a | 0).join(',')}): ${why}`); ks.failed++; }
    else { st.ok++; ks.ok++; }
  });
  return { st, cases: doc.cases.length };
}

const files = fs.existsSync(DIR) ? fs.readdirSync(DIR).filter(f => /^t4-p3sim2-.*\.json$/.test(f)).sort() : [];
if (!files.length) {
  test('simulate tick fixtures', { skip: 'no t4-p3sim2 fixtures: run tools/match-oracle/groups_p3sim2.py take, then gen' }, () => {});
}
for (const f of files) {
  test(`simulate one tick matches original: ${f}`, t => {
    const { st, cases } = runFile(path.join(DIR, f));
    const kinds = Object.entries(st.kinds).map(([k, v]) => `${k} ${v.ok}/${v.ok + v.notPorted + v.failed}`).join(', ');
    t.diagnostic(`${cases} cases: ${st.ok} ok, ${st.notPorted} not ported yet, ${st.failed.length} failed (${kinds})`);
    for (const [k, n] of st.notPortedWhy) t.diagnostic(`not ported x${n}: ${k}`);
    if (st.failed.length) assert.fail(`${st.failed.length} of ${cases} cases differ; first: ${st.failed.slice(0, 3).join(' || ')}`);
    if (st.notPorted) t.todo(`${st.notPorted} of ${cases} cases reach code not ported yet`);
  });
}

// Loaded as a plain script (no `module`, as in a browser page) the file must
// hang its api on the global object instead of exporting it. Its own
// dependencies still come through `require` here, so only the export branch
// of simulate.js is exercised.
test('simulate.js loads as a plain script and sets CMSimulate', () => {
  const vm = require('node:vm');
  const core = path.resolve(__dirname, '../core');
  const file = path.join(core, 'simulate.js');
  const ctx = { require: p => require(path.resolve(core, p)) };
  vm.runInNewContext(fs.readFileSync(file, 'utf8'), ctx, { filename: file });
  assert.strictEqual(typeof ctx.CMSimulate, 'object');
  assert.strictEqual(typeof ctx.CMSimulate.simulate, 'function');
  assert.strictEqual(typeof ctx.CMSimulate.tickBody, 'function');
});

module.exports = { runFile };
