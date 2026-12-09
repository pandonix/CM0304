// Byte-level read check, part 2 (part 1: readcheck.py, which records the
// bytes the original reads per case). Replays the same cases on the port
// and reports every heap or image byte the port reads that the original
// neither read nor changed, and that the port did not write itself first.
// Each such read is charged to the innermost src/core frame that made it.
//
//   node tools/match-oracle/readcheck.js OUT_DIR [--verbose]
//
// Exit code 1 when any case has an extra read.
'use strict';
Error.stackTraceLimit = 50;
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const ROOT = path.resolve(__dirname, '../..');
const SRC = path.join(ROOT, 'src');
const DIR = path.join(ROOT, 'copy/fixtures/match');
const FIXROOT = path.join(ROOT, 'copy/fixtures');
const PAGE = 4096;
const { Mem } = require(path.join(SRC, 'core/mem.js'));

// -- instrumentation of Mem ---------------------------------------------------------
const st = { on: false, ok: null, written: null, lo: [], hi: [], extra: null, dumps: [] };
// A probe case passes (PROBE, dump) among its arguments, PROBE 'P3..'
// (0x5033xxxx, one per stream: src/test/ports-p3*.js). The dump (0x100
// bytes, groups_p3*.py) is the harness's: the port reading its mode, label
// and registers there is not a read the original makes.
const PROBE_TAG = 0x5033, DUMP_SIZE = 0x100;
const probeDumps = args => {
  const out = [];
  for (let i = 0; i + 1 < (args || []).length; i++) {
    if ((args[i] >>> 16) === PROBE_TAG && args[i + 1]) out.push(args[i + 1] >>> 0);
  }
  return out;
};
const inDump = b => st.dumps.some(d => b >= d && b < d + DUMP_SIZE);
// A resume probe (dump dword 0 RESUME) enters the port at a label; the
// original, replayed by readcheck.py without the generator's hook, runs
// from the start instead, so its reads say nothing about the port's.
// readcheck.py does put the hooks of 00912020's resume probes (P3-F4,
// groups_p3f3.plain_hooks) on its machine: those cases are checked.
const RESUME = 0xfffffffe;
const RESUMED_OK = new Set(['00912020']);
const inRange = a => { for (let i = 0; i < st.lo.length; i++) if (a >= st.lo[i] && a < st.hi[i]) return true; return false; };
// The innermost three src/core frames, memory-view wrappers (mm.i32,
// fm.u32, Frame.i32 ...) skipped. null for a read made by the test harness
// itself (src/test, e.g. a probe port reading its stop address from an
// argument): not the port's read. null too for a read inside the C runtime
// calls the oracle machine runs as Python stubs (realloc, memmove, strcoll,
// wcscoll: machine.py CRT), whose reads its hook never sees.
const CRT_STUB = /at (?:Mem\.realloc \(|Object\.(?:realloc|memmove|strcoll|wcscoll) \(.*crt\.js:)/;
function where() {
  const lines = new Error().stack.split('\n').slice(3);
  const first = lines.find(x => !x.includes('mem.js') && !x.includes(__filename));
  if (first && first.includes(path.join(SRC, 'test'))) return null;
  if (lines.some(l => CRT_STUB.test(l))) return null;
  const out = [];
  for (const l of lines) {
    if (l.includes(path.join(SRC, 'core')) && !l.includes('mem.js')) {
      const m = /at (?:([\w.$<> ]+) )?\(?(.*?):(\d+):\d+\)?$/.exec(l.trim());
      if (m && /^(?:Object\.)?(mm|fm|Frame|view|sm|vm)\.(u8|i8|u16|i16|u32|i32)$/.test(m[1] || '')) continue;
      if (m) out.push(`${m[1] || '?'} (${path.basename(m[2])}:${m[3]})`);
      if (out.length === 3) break;
    }
  }
  if (out.length) return out.join(' <- ');
  const l = lines.find(x => !x.includes('mem.js') && !x.includes('readcheck.js'));
  return '? ' + (l ? l.trim().slice(0, 90) : '');
}
function noteRead(a, n, kind) {
  if (!st.on) return;
  a >>>= 0;
  let bad = null;
  for (let i = 0; i < n; i++) {
    const b = (a + i) >>> 0;
    if (st.ok.has(b) || st.written.has(b) || !inRange(b) || inDump(b)) continue;
    (bad = bad || []).push(b);
  }
  if (!bad) return;
  const at = where();
  if (at !== null) st.extra.push({ at, kind, addr: a, bytes: bad });
}
for (const [k, n] of [['u8', 1], ['u16', 2], ['i16', 2], ['u32', 4], ['i32', 4]]) {
  const f = Mem.prototype[k];
  Mem.prototype[k] = function (a) { noteRead(a, n, k); return f.call(this, a); };
}
const dirtyOf = new WeakMap();
for (const [k, n] of [['w8', 1], ['w16', 2], ['w32', 4]]) {
  const f = Mem.prototype[k];
  Mem.prototype[k] = function (a, v) {
    a >>>= 0;
    // Mark the page only once the write has landed: a write to an unmapped
    // address throws, and its page must not be restored later.
    const r = f.call(this, a, v);
    // (a port may write through a view made with Object.create(m))
    let o = this;
    while (o && !dirtyOf.has(o)) o = Object.getPrototypeOf(o);
    const d = o && dirtyOf.get(o);
    if (d) { d.add(a >>> 12); d.add((a + n - 1) >>> 12); }
    if (st.on) for (let i = 0; i < n; i++) st.written.add((a + i) >>> 0);
    return r;
  };
}
const { PORTS } = require(path.join(SRC, 'test/ports.js'));

// -- replay ---------------------------------------------------------------------
const out = process.argv[2];
const verbose = process.argv.includes('--verbose');
if (!out) { console.error('usage: node readcheck.js OUT_DIR [--verbose]'); process.exit(2); }
const images = new Map();
function image(doc) {
  if (!images.has(doc.image_file)) images.set(doc.image_file, new Uint8Array(fs.readFileSync(path.join(DIR, doc.image_file))));
  const img = images.get(doc.image_file).slice();
  for (const [a, hx] of doc.image_changes || []) img.set(Buffer.from(hx, 'hex'), a - doc.image_base);
  return img;
}

const byCulprit = new Map();   // culprit -> { cases, fns: Map, sample }
let total = 0, flagged = 0, skipped = 0, stale = 0, resumed = 0;
const perFixture = [];
for (const f of fs.readdirSync(out).filter(x => x.endsWith('.reads.json')).sort()) {
  const rec = JSON.parse(fs.readFileSync(path.join(out, f), 'utf8'));
  skipped += rec.not_reproduced || 0;
  if (!rec.cases.length) continue;
  let doc = JSON.parse(fs.readFileSync(path.join(DIR, rec.fixture + '.json'), 'utf8'));
  if (doc.world_ref) {
    const w = JSON.parse(fs.readFileSync(path.join(FIXROOT, doc.world_ref), 'utf8'));
    doc = { ...w, ...doc, world: w.world };
  }
  const world = zlib.gunzipSync(Buffer.from(doc.world, 'base64'));
  const heapBase = doc.heap_base || 0x10000000;
  const m = new Mem(heapBase, doc.heap_size || Math.max(world.length * 2, 0x2000000));
  m.bytes.set(world);
  const pristine = image(doc);
  const img = m.addSegment(doc.image_base, pristine.slice());
  if (doc.stack) m.addSegment(doc.stack[0], new Uint8Array(doc.stack[1]));
  else m.addSegment(0x30000000, new Uint8Array(0x1000000));
  const dirty = new Set();
  dirtyOf.set(m, dirty);
  const pageView = (page) => { const sg = m.seg(page * PAGE, PAGE); const o = page * PAGE - sg.base; return sg.bytes.subarray(o, o + PAGE); };
  const reference = page => {
    const a = page * PAGE;
    if (a >= m.heap.base && a < m.heap.end) {
      const o = a - m.heap.base, r = new Uint8Array(PAGE);
      r.set(world.subarray(o, Math.min(o + PAGE, world.length)));
      return r;
    }
    if (a >= img.base && a < img.end) return pristine.subarray(a - img.base, a - img.base + PAGE);
    return new Uint8Array(PAGE);
  };
  st.lo = [m.heap.base, img.base];
  st.hi = [m.heap.end, img.end];
  let bad = 0;
  for (const { case: ci, reads } of rec.cases) {
    const c = doc.cases[ci];
    if (!c) { stale++; continue; }
    for (const pg of dirty) pageView(pg).set(reference(pg));
    dirty.clear();
    m.brk = c.brk !== undefined ? c.brk : heapBase + world.length;
    m.sizes = new Map(doc.sizes);
    for (const [a, n] of c.sizes || []) m.sizes.set(a, n);
    for (const [a, hx] of c.writes) { const b = Buffer.from(hx, 'hex'); for (let i = 0; i < b.length; i++) m.w8(a + i, b[i]); }
    st.ok = new Set();
    for (const [a, n] of reads) for (let i = 0; i < n; i++) st.ok.add(a + i);
    for (const [a, hx] of c.changes) for (let i = 0; i < hx.length / 2; i++) st.ok.add(a + i);
    st.written = new Set();
    st.extra = [];
    if (c.calls.some(call => !RESUMED_OK.has(call.fn) && probeDumps(call.args).some(d => m.u32(d) === RESUME))) { resumed++; continue; }
    let err = null;
    for (const call of c.calls) {
      const port = PORTS[call.fn];
      if (!port) { err = 'no port'; break; }
      st.dumps = probeDumps(call.args);
      st.on = true;
      try { port(m, call.ecx, call.args); } catch (e) { err = String(e).slice(0, 60); }
      st.on = false;
      if (err) break;
    }
    total++;
    if (st.extra.length) {
      bad++; flagged++;
      const seen = new Set();
      for (const x of st.extra) {
        if (seen.has(x.at)) continue;
        seen.add(x.at);
        const e = byCulprit.get(x.at) || { cases: 0, fns: new Map(), sample: [] };
        e.cases++;
        e.fns.set(c.calls[0].fn, (e.fns.get(c.calls[0].fn) || 0) + 1);
        if (e.sample.length < 3) e.sample.push(`${rec.fixture}#${ci} ${x.kind}@${x.addr.toString(16)} extra ${x.bytes.map(b => (b - x.addr)).join(',')}`);
        byCulprit.set(x.at, e);
      }
    }
  }
  perFixture.push([rec.fixture, rec.cases.length, bad, rec.not_reproduced || 0]);
  if (verbose || bad) console.log(`${rec.fixture}: ${rec.cases.length} cases, ${bad} with extra reads, ${rec.not_reproduced || 0} not reproduced`);
}
console.log(`\n${total} cases checked, ${flagged} with extra reads, ${skipped} not reproduced (skipped)` +
  (stale ? `, ${stale} recorded cases missing from their fixture (regenerated since: record again)` : '') +
  (resumed ? `, ${resumed} resume-probe cases (not comparable: skipped)` : ''));
for (const [at, e] of [...byCulprit].sort((a, b) => b[1].cases - a[1].cases)) {
  console.log(`  ${at}: ${e.cases} cases; entry fns ${[...e.fns].map(([k, v]) => `${k}x${v}`).join(' ')}`);
  for (const s of e.sample) console.log(`      ${s}`);
}
process.exitCode = flagged ? 1 : 0;
