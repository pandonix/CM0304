// Function-level comparison with the original cm0304.exe (plan section 5.2).
//
// Fixtures come from tools/match-oracle/gen_fixtures.py, which runs the
// original functions in Unicorn. Each case starts from the same heap, applies
// the same writes, makes the same calls, and must produce the same return
// values and exactly the same heap bytes.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { Mem } = require('../core/mem.js');
const R = require('../core/random.js');
const A = require('../core/attributes.js');
const K = require('../core/curve.js');

const DIR = path.resolve(__dirname, '../../copy/fixtures/match');

// Original entry point -> port. Arguments arrive as uint32; the wrapper
// converts them the way the original's parameter types do.
const s = v => v | 0;
const PORTS = {
  '009748f0': (m, ecx, [seed]) => R.mtSeed(m, ecx, seed >>> 0),
  '00974850': (m, ecx, [n]) => R.get(m, ecx, s(n)),
  '008bca20': (m, ecx, [n]) => R.randLogged(m, ecx, s(n)),
  '008bca50': (m, ecx, [lo, hi]) => R.randRangeLogged(m, ecx, s(lo), s(hi)),
  '008ee0b0': (m, ecx, [i, f]) => A.effectiveAttribute(m, ecx, i, f),
  '008ee170': (m, ecx, [i, f]) => A.attributeWithModifiers(m, ecx, i, f),
  '008edf90': (m, ecx, [roll, action]) => A.rollByRating(m, ecx, roll, s(action)),
  '008e9960': (m, ecx) => A.rollFinishing(m, ecx),
  '008e9970': (m, ecx) => A.rollTackling(m, ecx),
  '008e9980': (m, ecx) => A.rollHeading(m, ecx),
  '008e99d0': (m, ecx) => A.rollLongShots(m, ecx),
  '008c3470': (m, ecx) => A.rollReflexes(m, ecx),
  '008c6560': (m, ecx, [v]) => K.isqrt32(v),
  '008c64d0': (m, ecx, [a, b]) => K.length(s(a), s(b)),
  '0094c500': (m, ecx, a) => K.init(m, ecx, ...a.map(s)),
  '0094bb80': (m, ecx) => K.coefficients(m, ecx),
  '0094bc60': (m, ecx) => K.nextSegment(m, ecx),
  '0094c7b0': (m, ecx) => K.step(m, ecx),
};

const hex = n => '0x' + (n >>> 0).toString(16);

function firstDiff(a, b, base) {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return hex(base + i) + ` port=${a[i]} original=${b[i]}`;
  return null;
}

// A Mem that records which 4 KB pages the port writes, so each case only
// restores and compares those pages plus the ones the original changed.
class TrackedMem extends Mem {
  constructor(base, size) { super(base, size); this.dirty = new Set(); }
  mark(a, n) { const o = this.off(a, n); this.dirty.add(o >> 12); this.dirty.add((o + n - 1) >> 12); }
  w8(a, v) { this.mark(a, 1); super.w8(a, v); }
  w16(a, v) { this.mark(a, 2); super.w16(a, v); }
  w32(a, v) { this.mark(a, 4); super.w32(a, v); }
}

const PAGE = 4096;
function pagesOf(list, base, pages) {
  for (const [addr, hx] of list) {
    const o = addr - base, n = hx.length / 2;
    for (let p = o >> 12; p <= (o + n - 1) >> 12; p++) pages.add(p);
  }
  return pages;
}

function runGroup(file) {
  const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  const world = Buffer.from(doc.world, 'base64');
  const base = doc.heap_base;
  const m = new TrackedMem(base, world.length);
  m.bytes.set(world);
  const expected = Buffer.from(world);
  const stats = { cases: 0, calls: 0, fns: new Set() };
  doc.cases.forEach((c, ci) => {
    // Restore the pages the previous case touched.
    for (const p of m.dirty) {
      m.bytes.set(world.subarray(p * PAGE, (p + 1) * PAGE), p * PAGE);
      expected.set(world.subarray(p * PAGE, (p + 1) * PAGE), p * PAGE);
    }
    m.dirty.clear();
    const pages = pagesOf(c.changes, base, pagesOf(c.writes, base, new Set()));
    for (const p of pages) m.dirty.add(p);
    for (const [addr, hx] of c.writes) {
      const b = Buffer.from(hx, 'hex');
      m.bytes.set(b, addr - base);
      expected.set(b, addr - base);
    }
    for (const [addr, hx] of c.changes) expected.set(Buffer.from(hx, 'hex'), addr - base);
    c.calls.forEach((call, k) => {
      const port = PORTS[call.fn];
      assert.ok(port, `no port registered for ${call.fn}`);
      const got = port(m, call.ecx, call.args);
      if (call.ret !== null) {
        const want = call.ret;
        const norm = want < 0 ? (got | 0) : (got >>> 0);
        assert.strictEqual(norm, want,
          `${doc.group} case ${ci} call ${k} ${call.fn}(${call.args.map(hex)}) returned ${got}, original ${want}`);
      }
      stats.calls++;
      stats.fns.add(call.fn);
    });
    for (const p of m.dirty) {
      const a = m.bytes.subarray(p * PAGE, (p + 1) * PAGE), b = expected.subarray(p * PAGE, (p + 1) * PAGE);
      if (Buffer.compare(a, b) !== 0) {
        assert.fail(`${doc.group} case ${ci}: heap differs at ${firstDiff(a, b, base + p * PAGE)}`);
      }
    }
    stats.cases++;
  });
  return stats;
}

const files = fs.existsSync(DIR) ? fs.readdirSync(DIR).filter(f => /^m1-.*\.json$/.test(f)).sort() : [];
if (!files.length) {
  test('oracle fixtures', { skip: 'missing original fixtures: run tools/match-oracle/gen_fixtures.py' }, () => {});
}
for (const f of files) {
  test(`matches original: ${f}`, () => {
    const st = runGroup(path.join(DIR, f));
    assert.ok(st.cases > 0);
    test.diagnostic?.(`${f}: ${st.cases} cases, ${st.calls} calls, functions ${[...st.fns].join(' ')}`);
  });
}
