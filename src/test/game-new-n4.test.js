// W2C-N4: a new game's competitions told apart by their names and the
// ready-made tactics (src/game/game-new-n4.js; docs/game-w2c.md, section 17),
// and the search without regard to capitals (0097c380, game-matchday.js),
// against the original:
//  - each original call recorded by tools/game-oracle/w2cn4_cases.py runs as
//    ported, whole: 0 differences at the return (heap, .data, the allocator,
//    the counters, the frame down to what the way out gives back, the whole
//    stack above the call, and eax);
//  - 00979850 on all 65,536 units and 0097c380 on 3,000 made pairs of texts;
//  - the steps of the new game's recording (copy/game-oracle/w2c/steps/setup)
//    whose function is one of these: 0 differences, or stopped at a function
//    outside this file;
//  - faults planted on the paths the recorded calls take are reported.
// The default run takes the calls that cover a branch edge and every
// SAMPLE-th of the others; N4_FULL=1 takes all of them.
// Heavy (replays of the records): run it alone through heavy.sh.
// Skipped without the save-derived records (copy/, not in git).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const SRC = path.join(ROOT, 'src');
const W2S = require(path.join(ROOT, 'tools', 'game-oracle', 'w2s_steps.js'));
const W1S = require(path.join(ROOT, 'tools', 'game-oracle', 'w1s_steps.js'));
const T = require('./game-trace.js');
const GS = require('../game/game-state.js');
const { compare } = require('../game/game-cmp.js');
const N4 = require('../game/game-new-n4.js');
const { withRegs } = require('../game/game-rules-base.js');
const regsOf = meta => (meta.regs ? { eax: meta.regs.eax, ebx: meta.regs.ebx, ebp: meta.regs.ebp, esi: meta.regs.esi, edi: meta.regs.edi } : {});
const STEPS_DIR = path.join(ROOT, 'copy', 'game-oracle', 'w2c', 'steps');

// 0097c380 is game-matchday.js's
const SPEC = Object.assign({}, N4.SPEC, { [0x0097c380]: { args: 3, ret: 'u32' } });

const u32 = v => v >>> 0;
const hx = a => (+a).toString(16).padStart(8, '0');
const MINE = new Set(Object.keys(N4.PORTS).map(hx));
const line = r => `${r.call}/${r.callee} @${r.n}: ${r.status} ${r.at || ''} ${r.error || r.diffs || ''}`;
const has = s => fs.existsSync(path.join(STEPS_DIR, s, 'index.json'));

const FULL = !!process.env.N4_FULL;
const SAMPLE = 8;

test('game-new-n4.js: every port has a SPEC entry', () => {
  assert.deepStrictEqual(Object.keys(N4.PORTS).filter(a => !N4.SPEC[a]), []);
});

// ---- the recorded calls (w2cn4_cases.py) ------------------------------------

const read = f => GS.decode(new Uint8Array(fs.readFileSync(f)));

function cloneState(st) {
  const regions = {};
  for (const [k, g] of Object.entries(st.regions)) regions[k] = { lo: g.lo, len: g.len, buf: g.buf.slice() };
  return Object.assign({}, st, {
    regions,
    sizes: new Map(st.sizes),
    free: new Map([...st.free].map(([k, v]) => [k, v.slice()])),
    files: new Map([...st.files].map(([k, o]) => [k, Object.assign({}, o, { data: o.data.slice() })])),
    finds: new Map([...st.finds].map(([k, v]) => [k, v.map(e => e.slice())])),
    vfs: { overlay: new Map(st.vfs.overlay), deleted: new Set(st.vfs.deleted), dirs: new Set(st.vfs.dirs) },
  });
}

// one replay of the day's records up to each case's step (one step's base
// kept at a time: the cases are in step order)
function caseSet(name) {
  const save = name;
  const DIR = path.join(STEPS_DIR, save);
  const CDIR = path.join(ROOT, 'copy', 'game-oracle', 'w2cn4', name);
  const skip = !has(save) ? 'no ' + DIR : !fs.existsSync(path.join(CDIR, 'index.json')) && 'no ' + CDIR;
  let cur = null, upto = -1, files = null, idx = null, kept = null;
  const index = () => idx || (idx = JSON.parse(fs.readFileSync(path.join(CDIR, 'index.json'), 'utf8')));
  function baseState(k) {
    if (kept && kept.k === k) return kept.st;
    if (k < upto) { cur = null; upto = -1; }
    if (!cur) cur = GS.emptyState();
    if (!files) files = fs.readdirSync(DIR).filter(x => /^\d{4}\.cmgs$/.test(x)).sort();
    for (let i = upto + 1; i <= k; i++) GS.applyRecord(cur, read(path.join(DIR, files[i])));
    upto = k;
    kept = { k, st: cloneState(cur) };
    return kept.st;
  }
  return { save: name, skip, index, baseState, CDIR };
}

let ports = null;
function runtime(st) {
  if (!ports) ports = { regAll: W1S.legSetups(SRC).regAll, extra: W2S.gamePorts(SRC) };
  const meta = st.meta;
  const before = Object.assign({}, st, {
    files: new Map([...st.files].map(([k, o]) => [k, Object.assign({}, o, { data: o.data.slice() })])) });
  const R = T.runtimeAt(before, u32(meta.esp - 4), undefined, true);
  const teb = before.regions.teb;
  if (teb && teb.len) R.m.addSegment(teb.lo, teb.buf.slice(0, teb.len));
  ports.regAll(R);
  for (const [a, f] of Object.entries(ports.extra)) if (!R.ports.has(Number(a))) R.ports.set(Number(a), f);
  for (const [a, f] of Object.entries(N4.PORTS)) R.ports.set(Number(a), f);
  const g = meta.regs;
  R.regs = { ebx: g.ebx >>> 0, esi: g.esi >>> 0, edi: g.edi >>> 0, ebp: g.ebp >>> 0, eax: g.eax >>> 0 };
  return { R, before };
}

// a working copy of a step's base state: a record (a delta from the base)
// applied after what the previous ones changed is put back; a post record
// (a delta from its pre) on top
function work(base) {
  const W = cloneState(base);
  let dirty = [];
  function put(rec) {
    const h = rec.header, pay = rec.payload;
    for (const [r, [lo, n]] of Object.entries(h.regions)) {
      const g = W.regions[r];
      g.lo = lo;
      if (n > g.buf.length) { const nb = new Uint8Array(n + (16 << 20)); nb.set(g.buf.subarray(0, g.len)); g.buf = nb; }
      if (n < g.len) g.buf.fill(0, n, g.len);
      g.len = n;
    }
    for (const [r, off, n, po] of h.ranges) { W.regions[r].buf.set(pay.subarray(po, po + n), off); dirty.push([r, off, n]); }
    const sz = h.sizes;
    if (sz.reset) W.sizes = new Map();
    const dv = (o, k) => new DataView(pay.buffer, pay.byteOffset + o, 4 * k);
    const sv = dv(sz.set[0], 2 * sz.set[1]);
    for (let i = 0; i < sz.set[1]; i++) W.sizes.set(sv.getUint32(8 * i, true), sv.getUint32(8 * i + 4, true));
    const dl = dv(sz.del[0], sz.del[1]);
    for (let i = 0; i < sz.del[1]; i++) W.sizes.delete(dl.getUint32(4 * i, true));
    W.free = new Map(h.free.map(([cap, po, k]) => {
      const v = dv(po, k), out = new Array(k);
      for (let i = 0; i < k; i++) out[i] = v.getUint32(4 * i, true);
      return [cap, out];
    }));
    W.brk = h.brk; W.live = h.live; W.tick = h.tick; W.rand = h.rand; W.tm = h.tm; W.nextFind = h.next_find;
    // the files and folders at that moment too
    W.files = new Map(h.files.map(([f, name, mode, pos, writing, dirty, po, n]) =>
      [f, { path: name, mode, pos, writing, dirty, data: po === -1 ? (W.files.get(f) || {}).data : pay.slice(po, po + n) }]));
    for (const [name, po, n] of h.vfs.set) W.vfs.overlay.set(name, pay.slice(po, po + n));
    for (const name of h.vfs.del) W.vfs.overlay.delete(name);
    W.vfs.deleted = new Set(h.vfs.deleted);
    W.vfs.dirs = new Set(h.vfs.dirs);
    W.meta = h.meta || {};
  }
  function reset() {
    for (const [r, off, n] of dirty) {
      const g = W.regions[r], o = base.regions[r];
      const m = Math.max(0, Math.min(n, o.len - off));
      if (m > 0) g.buf.set(o.buf.subarray(off, off + m), off);
      if (m < n) g.buf.fill(0, off + Math.max(m, 0), off + n);
    }
    dirty = [];
    for (const r of Object.keys(W.regions)) {
      const g = W.regions[r], o = base.regions[r];
      if (g.len > o.len) g.buf.fill(0, o.len, g.len);
      g.len = o.len; g.lo = o.lo;
    }
    W.sizes = new Map(base.sizes);
    W.files = new Map(base.files);
    W.vfs = { overlay: new Map(base.vfs.overlay), deleted: new Set(base.vfs.deleted), dirs: new Set(base.vfs.dirs) };
  }
  return { W, put, reset };
}

const bytesEq = (x, y) => x.length === y.length && Buffer.from(x.buffer, x.byteOffset, x.length).equals(Buffer.from(y.buffer, y.byteOffset, y.length));
// the heap, .data, the allocator and the counters exactly equal (fast);
// else the full comparison (game-cmp.js: live, slack and dead bytes)
function diffFast(W, R, eaxBad) {
  const m = R.m, env = R.env;
  const hp = W.regions.heap;
  const same = hp.lo === m.heap.base && bytesEq(hp.buf.subarray(0, hp.len), m.heapBytes())
    && bytesEq(W.regions.data.buf.subarray(0, W.regions.data.len), m.data)
    && W.sizes.size === m.arena.sizes.size && [...W.sizes].every(([k, v]) => m.arena.sizes.get(k) === v)
    && W.brk === m.brk && W.live === m.arena.live && W.tick === env.tick && W.rand === env.rand
    && JSON.stringify([...W.free].filter(([, l]) => l.length).sort((p, q) => p[0] - q[0]))
      === JSON.stringify([...m.arena.free].filter(([, l]) => l.length).sort((p, q) => p[0] - q[0]));
  if (same) return { n: eaxBad ? 1 : 0, first: [], same: [] };
  const r = compare(W, m, { limit: 4 });
  const n = r.blocks_only_a + r.blocks_only_b + r.size_differs + r.live_bytes + r.slack_differs + r.dead_bytes_differ + r.data_bytes;
  const extra = ['brk', 'live'].filter(k => (k === 'brk' ? m.brk : m.arena.live) !== W[k])
    .concat(['tick', 'rand'].filter(k => env[k] !== W[k]));
  if (n > 0 && !r.first.length) {                            // no live byte: which count, and where in the freed blocks
    r.first.push(JSON.stringify(Object.fromEntries(['blocks_only_a', 'blocks_only_b', 'size_differs', 'slack_differs', 'dead_bytes_differ', 'data_bytes'].filter(k => r[k]).map(k => [k, r[k]]))));
    const x = hp.buf.subarray(0, hp.len), y = m.heapBytes();
    for (let k = 0, c = 0; k < x.length && c < 12; k++) if (x[k] !== y[k]) { c++; r.first.push(`${hx(hp.lo + k)}: ${x[k]} | ${y[k]}`); }
  }
  if (n + extra.length === 0) {                              // the blocks are the same, the free lists or their sizes are not
    const same_ = { heap: hp.lo === m.heap.base && bytesEq(hp.buf.subarray(0, hp.len), m.heapBytes()), length: hp.len === m.heapBytes().length,
      data: bytesEq(W.regions.data.buf.subarray(0, W.regions.data.len), m.data), sizes: W.sizes.size === m.arena.sizes.size && [...W.sizes].every(([k, v]) => m.arena.sizes.get(k) === v) };
    for (const [k, v] of Object.entries(same_)) if (!v) r.first.push(k + ' differs');
    if (!same_.heap) { const x = hp.buf.subarray(0, hp.len), y = m.heapBytes(); for (let k = 0, c = 0; k < Math.max(x.length, y.length) && c < 12; k++) if (x[k] !== y[k]) { c++; r.first.push(`${hx(hp.lo + k)}: ${x[k]} | ${y[k]}`); } }
    for (const k of new Set([...W.free.keys(), ...m.arena.free.keys()])) {
      const p = JSON.stringify(W.free.get(k) || []), q = JSON.stringify(m.arena.free.get(k) || []);
      if (p !== q) r.first.push(`free ${k}: ${p.slice(0, 300)} | ${q.slice(0, 300)}`);
    }
  }
  return { n: n + extra.length + (eaxBad ? 1 : 0) + (n + extra.length === 0 ? 1 : 0), first: r.first, same: extra };
}

const stopOf = e => {
  const m = /0x([0-9a-f]{8}) not ported|Unported[^0-9a-f]*([0-9a-f]{8})/i.exec(String(e && e.message));
  return m ? (m[1] || m[2]) : String(e && e.message).slice(0, 120);
};

// the bytes of [lo, hi) of the stack that differ
function stackDiff(want, R, lo, hi) {
  const g = want.regions.stack;
  const out = [];
  for (let a = lo; a < hi; a++) {
    if (R.m.u8(a) !== g.buf[a - g.lo]) { out.push(hx(a)); if (out.length >= 400) break; }
  }
  return out;
}

function loadInto(R, st, sp) {
  const m = R.m;
  const h = st.regions.heap;
  m._grow(h.lo + h.len);
  m.heap.bytes.fill(0, h.len);
  m.heap.bytes.set(h.buf.subarray(0, h.len), 0);
  m.arena.brk = st.brk;
  m.arena.sizes = new Map(st.sizes);
  m.arena.free = new Map([...st.free].map(([k, v]) => [k, v.slice()]));
  m.arena.live = st.live;
  if (st.brk - h.lo > m.arena.peak) m.arena.peak = st.brk - h.lo;
  m.data.set(st.regions.data.buf.subarray(0, st.regions.data.len));
  const g = st.regions.stack;
  for (const s of m.segments) {
    if (s.base === 0x0efe0000) continue;
    const lo = Math.max(s.base, g.lo), hi = Math.min(s.base + s.bytes.length, g.lo + g.len, sp >>> 0);
    if (lo < hi) s.bytes.set(g.buf.subarray(lo - g.lo, hi - g.lo), lo - s.base);
  }
  const env = R.env;
  env.tick = st.tick; env.rand = st.rand; env.tm = st.tm; env.nextFind = st.nextFind;
  env.files = new Map([...st.files].map(([k, o]) => [k, Object.assign({}, o, { data: o.data.slice() })]));
  env.finds = new Map([...st.finds].map(([k, v]) => [k, v.map(x => x.slice())]));
  env.vfs.overlay = new Map(st.vfs.overlay);
  env.vfs.deleted = new Set(st.vfs.deleted);
  env.vfs.dirs = new Set(st.vfs.dirs);
}

// what of eax is not compared: all of it where the port gives nothing back
// (no caller reads it: its next use of eax is a load), the upper bytes where
// it gives a byte or a word (the callers test al or ax); a double is in st0,
// which the record does not have
const LOW = { none: 0, f64: 0, u8: 0xff, u16: 0xffff, void: 0 };
const EAX = Object.fromEntries(Object.entries(SPEC).filter(([, x]) => x.ret in LOW).map(([a, x]) => [hx(a), LOW[x.ret]]));
// (which: behind each call w2cbr_eaxuse.py finds al loaded again before it is
// read for the functions of ret 'none'; those of 'u8' set al at each way out)
// frames aligned to 8: [locals, pushes] in the record
const depthOf = (d, E) => (Array.isArray(d) ? E - ((((E - 4) & ~7) >>> 0) - d[0] - 4 * d[1]) : d);

// one recorded call: from its pre to its post, the calls nobody ported
// spliced; one working copy per step. Every record is a change from the
// step's pre record.
// a stop at code nobody ported is allowed outside this file's functions
// (their sizes: w2cn4_cases.py); such a call is counted, not compared
const SIZES = [...fs.readFileSync(path.join(ROOT, 'tools', 'game-oracle', 'w2cn4_cases.py'), 'utf8').matchAll(/0x([0-9a-f]{8}): (\d+)/g)]
  .map(x => [parseInt(x[1], 16), +x[2]]).filter(x => SPEC[x[0]]);
const outside = at => /^[0-9a-f]{8}$/.test(at) && !SIZES.some(([a, n]) => parseInt(at, 16) >= a && parseInt(at, 16) < a + n);
// the record keeps the first arguments only: the others are on the stack
const argsOf = (R, meta, n) => Array.from({ length: n }, (_, i) => (i < meta.args.length ? meta.args[i] : R.m.u32(u32(meta.esp + 4 * i))));
const works = new Map();
const HITS = new Set();
function runOne(cs, name, rec, plant) {
  if (global.gc) global.gc();                                 // (node --expose-gc: each call's memory given back)
  const key = cs.save + '/' + rec.step;
  if (!works.has(key)) { works.clear(); works.set(key, work(cs.baseState(rec.step))); }
  const wk = works.get(key);
  const base = cs.baseState(rec.step);
  const state = () => Object.assign({}, wk.W, { files: new Map(wk.W.files), finds: base.finds });
  const load = f => { wk.reset(); wk.put(read(path.join(cs.CDIR, f + '.cmgs'))); };
  load(name + '-pre');
  const st = state();
  const meta = st.meta;
  const { R } = runtime(st);
  const fn = parseInt(rec.fn, 16);
  const nargs = SPEC[fn].args;
  const E = u32(meta.esp - 4), top = (g => u32(g.lo + g.buf.length))(wk.W.regions.stack);   // (the callers' frames too: messages are built there)
  const at = a => { const d = parseInt(a, 16) - E; return 'E' + (d < 0 ? '-' : '+') + Math.abs(d).toString(16); };
  const bad = [];
  let next = 0;
  const fr = rec.frontier;
  // the entry esp of each call under way: the slot holds the original's
  // return address, which no port writes
  const open = [], own = [];
  // a stack byte as the function whose frame it is in and its offset
  const inFrame = a => { for (let i = open.length - 1; i >= 0; i--) if (a < open[i]) return hx(own[i]) + '-' + (open[i] - a).toString(16); return at(hx(a)); };
  const port0 = R.port.bind(R);
  R.port = addr => {
    const f = port0(addr);
    return (R2, ...a) => { open.push(u32(R2.sp)); own.push(addr); try { return f(R2, ...a); } finally { open.pop(); own.pop(); } };
  };
  for (const f of new Set(fr.map(x => x.fn))) {
    R.ports.set(parseInt(f, 16), (R2, ecx, ...a) => {
      const x = fr[next++];
      if (!x || x.fn !== f) throw new Error(`${name}: spliced call ${next} is of ${f}, the original's ${x && x.fn}`);
      if (x.light) {
        // recorded without its states: the bytes it wrote are put
        const got = [ecx, u32(R2.sp + 4), ...a].map(u32), want = [x.ecx, x.esp, ...x.args].map(u32);
        if (want.some((v, i) => v !== got[i])) bad.push(`${name}: spliced call ${next} of ${f}: ${got.map(hx)} want ${want.map(hx)}`);
        for (const [p, b] of x.wrote || []) Buffer.from(b, 'hex').forEach((v, i) => R2.m.w8(u32(p + i), v));
        return x.eax >>> 0;
      }
      // the bytes of locals not set yet (recorded): what earlier calls left
      const left = a => x.stale.some(([p, n]) => u32(a - p) < n);
      load(x.name + '-pre');
      const d = diffFast(wk.W, R2, false);
      if (d.n) bad.push(`${x.name}: ${d.n} at entry ${JSON.stringify(d.first)} ${JSON.stringify(d.same)}`);
      if (u32(R2.sp + 4) !== wk.W.meta.esp) bad.push(`${x.name}: esp ${hx(R2.sp)} want ${hx(wk.W.meta.esp - 4)}`);
      const sd = [];
      const from = u32(R2.sp + 4);
      for (let a = from, i = open.length - 1; a < top; i--) {
        const slot = i > 0 ? open[i - 1] : E;         // the next call out
        sd.push(...stackDiff(wk.W, R2, a, Math.min(slot, top)));
        a = slot + 4;
        if (i <= 0) { sd.push(...stackDiff(wk.W, R2, a, top)); break; }
      }
      const g0 = wk.W.regions.stack, above = g0.buf.slice(from - g0.lo, top - g0.lo);
      for (let i = sd.length - 1; i >= 0; i--) if (left(parseInt(sd[i], 16))) sd.splice(i, 1);
      if (sd.length) bad.push(`${x.name}: frame bytes differ at ${sd.slice(0, +process.env.N4_BYTES || 8).map(a => inFrame(parseInt(a, 16))).join(' ')}`);
      load(x.name + '-post');
      loadInto(R2, state(), R2.sp);
      // what it changed in its callers' locals
      const g1 = wk.W.regions.stack;
      above.forEach((v, i) => { const w = g1.buf[from - g1.lo + i]; if (w !== v || left(u32(from + i))) R2.m.w8(u32(from + i), w); });
      return wk.W.meta.eax >>> 0;
    });
  }
  const undo = plant ? plant(R) : null;
  const HIT = plant ? plant.HIT : N4.HIT;
  if (plant) HIT.clear();
  for (const l of N4.HIT) HITS.add(l);
  N4.HIT.clear();
  let eax;
  try { eax = withRegs(R, regsOf(meta), () => R.call(fn, meta.ecx >>> 0, ...argsOf(R, meta, nargs))); } catch (e) {
    if (process.env.N4_DEBUG) console.log(name, e.stack.split('\n').slice(0, 12).join('\n'));
    // blocks left for the second part of this work, in functions taken here
    if (outside(stopOf(e)) && !bad.length) return { later: stopOf(e), diffs: 0, first: [], same: [], bad };
    return { stopped: stopOf(e), diffs: 1, first: [], same: [], bad };
  } finally { if (undo) undo(); }
  if (next !== fr.length) bad.push(`${name}: ${next} spliced calls, the original makes ${fr.length}`);
  load(name + '-post');
  const d = diffFast(wk.W, R, (((eax >>> 0) ^ (wk.W.meta.eax >>> 0)) & (EAX[rec.fn] === undefined ? -1 : EAX[rec.fn])) !== 0);
  const depth = depthOf(rec.depth, E);
  const sd = stackDiff(wk.W, R, u32(E - depth), E).concat(stackDiff(wk.W, R, u32(E + 4), top));
  if (sd.length) bad.push(`${name}: frame bytes differ at ${sd.slice(0, +process.env.N4_BYTES || 8).map(a => at(a) + (process.env.N4_BYTES ? ':' + R.m.u8(parseInt(a, 16)).toString(16) + '/' + wk.W.regions.stack.buf[parseInt(a, 16) - wk.W.regions.stack.lo].toString(16) : '')).join(' ')}`);
  return { diffs: d.n + bad.length, first: d.first, same: d.same, eax: eax >>> 0, want: wk.W.meta.eax >>> 0, bad };
}

const SAVES = ['setup'].map(caseSet);
const show = (name, r) => `${name}: ${r.stopped || ''} ${r.diffs} ${JSON.stringify(r.first)} ${JSON.stringify(r.same)} eax ${hx(r.eax || 0)} want ${hx(r.want || 0)} ${(r.bad || []).join('; ')}`;
// the fixed sample: the calls listed in the index as covering a new
// branch edge, and every SAMPLE-th of the others
const ONLY = process.env.N4_ONLY && new RegExp(process.env.N4_ONLY);
const pickOf = all => Object.keys(all).filter((n, i) => SPEC[parseInt(all[n].fn, 16)] && (ONLY ? ONLY.test(n) : FULL || all[n].cover || i % SAMPLE === 0));

for (const cs of SAVES) {
  test(`${cs.save}: each recorded call gives 0 differences (heap, .data, the frame, eax in full)`, { skip: cs.skip }, () => {
    const cases = cs.index().cases;
    const bad = [];
    const seen = {}, stops = {}, whole = {};
    let spliced = 0;
    for (const name of pickOf(cases)) {
      const r = runOne(cs, name, cases[name]);
      seen[cases[name].fn] = (seen[cases[name].fn] || 0) + 1;
      spliced += cases[name].frontier.length;
      if (r.diffs) bad.push(show(name, r));
      else if (r.later) stops[cases[name].fn + ' at ' + r.later] = (stops[cases[name].fn + ' at ' + r.later] || 0) + 1;
      else whole[cases[name].fn] = (whole[cases[name].fn] || 0) + 1;
    }
    console.log(cs.save, 'calls', JSON.stringify(seen), 'spliced', spliced, 'whole and equal', JSON.stringify(whole), 'stopped outside', JSON.stringify(stops), 'bad', bad.length);
    assert.deepStrictEqual(bad.slice(0, +process.env.N4_SHOW || 20), []);
  });
}

// the branch labels the recorded calls reached (the others are listed in
// the docs section as untested)
test('the branch labels reached by the recorded calls', { skip: SAVES[0].skip }, () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'game', 'game-new-n4.js'), 'utf8');
  const all = [...new Set([...src.matchAll(/h\('([^']+)'\)/g)].map(x => x[1]))];
  for (const l of N4.HIT) HITS.add(l);
  console.log('hit', JSON.stringify([...HITS].sort()));
  console.log('not hit (fixed labels)', JSON.stringify(all.filter(k => !HITS.has(k))));
  assert.ok(HITS.size > 0);
});

// ---- the steps ---------------------------------------------------------------

const ONLY_STEPS = new Set([...MINE, '0097c380']);

test('setup: the steps of these functions: no differences or errors, none stops at a port of this file',
  { skip: !has('setup') && 'no setup' }, () => {
    const rows = W2S.runSave('setup', { only: ONLY_STEPS, stepsDir: STEPS_DIR }).rows;
    const bad = rows.filter(r => r.status === 'diff' || r.status === 'error' || r.status === 'no-post' ||
      (r.status === 'stopped' && MINE.has(r.at)));
    assert.deepStrictEqual(bad.map(line), []);
    const by = {};
    for (const r of rows) if (r.status !== 'ok') by[r.at] = (by[r.at] || 0) + 1;
    console.log('setup', 'ok', rows.filter(r => r.status === 'ok').length, JSON.stringify(by));
  });

// ---- reverse checks ------------------------------------------------------------

const OWNF = 'game-new-n4.js';
const srcOf = f => fs.readFileSync(path.join(__dirname, '..', 'game', f), 'utf8');
function variant(from, to, f = OWNF) {
  const file = path.join(__dirname, '..', 'game', f);
  const src = srcOf(f);
  assert.ok(src.includes(from), from);
  const mod = { exports: {} };
  new Function('module', 'require', src.replace(from, to)).call({}, mod, p => require(path.join(path.dirname(file), p)));
  return mod.exports;
}
// (its labels are its own: SHORT needs those of the code that ran)
const plantAll = mod => {
  const f = R => {
    for (const [a, g] of Object.entries(mod.PORTS)) R.ports.set(Number(a), g);
    return null;
  };
  f.HIT = mod.HIT || new Set();                               // (game-matchday.js has none)
  return f;
};

const DAYF = 'game-matchday.js';
const PLANTS = [
  // the search (the others: MADE below)
  ['let i = from, found = false;', 'let i = from + 1, found = false;', DAYF, '0097c380'],
  ['if (k < m.u16(u32(node_ + 4))) {', 'if (k + 1 < m.u16(u32(node_ + 4))) {'],
  // the texts of a place holder
  ["u32(t + (own ? 0x1c : 0xc))", "u32(t + (own ? 0xc : 0x1c))"],
  ['c.A(COPY, out, u32(t + 4));\n    return end(m.u8(u32(t + 0x10)));', 'c.A(COPY, out, u32(t + 4));\n    return end(m.u8(u32(t + 0x10)) + 1);'],
  ['return give(t + 0x20, 0);', 'return give(t + 0x20, 1);'],
  // the added competitions
  ['0x00c10c28, 0x00c10be0, 0,', '0x00c10be0, 0x00c10be0, 0,', undefined, '0074bbd0'],
  ['KINDS[k - 1]', 'KINDS[k]'],
  ['m.w8(f(0x4c), 2);', 'm.w8(f(0x4c), 3);'],
  ['m.w16(f(0x48), m.u16(F(0x74)));', 'm.w16(f(0x48), m.u16(F(0x78)));'],
  ['m.w32(u32(x + 8), c.X(list, 4, x));', 'c.X(list, 4, x);'],
  ['const id = u32(made + 0x3e8);', 'const id = u32(made + 0x3e7);'],
  ['[0x58, 3, 0x60]]', '[0x58, 2, 0x60]]', undefined, '00406560'],
  // the kinds and age groups
  ["if (any(0x29)) put(0x4a, 4);", "if (any(0x29)) put(0x4a, 3);"],
  ['m.i8(f(0x5a)) > 0x28)', 'm.i8(f(0x5a)) > 0x14)'],
  ['put(0x4c, 6);', 'put(0x4c, 7);'],
  ["if (age === 4 && w(0x38) === 0) off('8f50');", ''],
  ['now !== 0x1b && now !== 0x1e', 'now !== 0x1b && now !== 0x1f'],
  ['if (last === 7 || last === 8)', 'if (last === 7)'],
  ['0x1900e)', '0x1900f)'],
  // the tactics
  ['const there = c.x(folder, 0x10, u32(S + 8)) !== 0;', 'const there = true;'],
  ['c.A(0x00401170, FILE);\n    return end(1);', 'c.A(0x00401170, FILE);\n    return end(0);', undefined, '008c19a0'],
  ['folder, name, F(0x24), 0, 3)', 'folder, name, F(0x2c), 0, 3)', undefined, '008c1650'],
  ['c.X(r.edi, 4, r.esi);', ''],
  ['v >= 1 && v <= 0x15', 'v >= 1 && v <= 2'],
  ["h('7ec3'); k = F(0xd); m.w8(k, 3);", "h('7ec3'); k = F(0xd); m.w8(k, 4);"],
  ['m.w32(u32(x + 4), team);', 'm.w32(u32(x + 4), man);'],
  ["m.w32(u32(E - 0x14), 0x006a85ae);", ''],
];

// a planted fault can make a loop endless: 60 s for each planted run
function limited(f, ms = 60000) {
  globalThis.__planted = f;
  try { return require('vm').runInThisContext('__planted()', { timeout: ms }); }
  catch (e) { if (e.code !== 'ERR_SCRIPT_EXECUTION_TIMEOUT') throw e; return { diffs: 1, stopped: 'NO END after ' + ms / 1000 + ' s: confirm in a new process' }; }
}

test('planted faults on the recorded paths are reported; the unplanted code reports nothing', { skip: SAVES.some(cs => cs.skip) && 'no samples' }, () => {
  // one pass over the calls: each plant on the calls of the function it is
  // in, until one reports it; the source loaded again unchanged (the control)
  // on the same calls
  // the function a plant is in (or, for one without calls of its own, the
  // caller given)
  const fnOf = (from, f) => srcOf(f).slice(0, srcOf(f).indexOf(from)).match(/^  def\((0x[0-9a-f]{8})/gm).pop().slice(6);
  const left = PLANTS.map(([from, to, f = OWNF, on = null]) => ({ to, f, fn: on || hx(fnOf(from, f)), mod: variant(from, to, f), calls: 0 }));
  const sames = {}, wrong = [];
  for (const p of left) sames[p.f] = sames[p.f] || variant('', '', p.f);
  for (const cs of SAVES) {
    if (cs.skip) continue;
    const all = cs.index().cases;
    for (const n of Object.keys(all)) {
      const due = left.filter(p => !p.by && p.fn === all[n].fn);
      if (!due.length) continue;
      const r0 = runOne(cs, n, all[n], plantAll(sames[due[0].f]));
      if (r0.diffs) wrong.push(n);
      if (r0.later) continue;
      for (const p of due) {
        const r = limited(() => runOne(cs, n, all[n], plantAll(p.mod)));
        p.calls++;
        if (r.diffs || r.later) { p.by = cs.save + ' ' + n; console.log(p.fn, 'reported by', p.by, r.stopped ? '(stopped: ' + r.stopped + ')' : '', JSON.stringify(p.to)); }
      }
    }
  }
  assert.deepStrictEqual(left.filter(p => !p.by).map(p => `${p.fn} (${p.calls} calls) ${p.to}`), []);
  assert.deepStrictEqual(wrong, [], 'unplanted');
});

const OUT = path.join(ROOT, 'copy', 'game-oracle', 'w2cn4');
const unitsBad = mod => {
  const b = fs.readFileSync(path.join(OUT, 'units.bin'));
  const bad = [];
  for (let c = 0; c < 0x10000; c++) if (mod.PORTS[0x00979850](null, null, c) !== b.readUInt16LE(2 * c)) bad.push(c);
  return bad;
};
const noUnits = !fs.existsSync(path.join(OUT, 'units.bin')) && 'no units.bin';
test('00979850: all 65,536 units as the original with its own msvcr71.dll', { skip: noUnits }, () => {
  assert.deepStrictEqual(unitsBad(N4), []);
});

function made(plant) {
  const d = JSON.parse(fs.readFileSync(path.join(OUT, 'made.json'), 'utf8'));
  const { R } = runtime(cloneState(SAVES[0].baseState(d.step)));
  if (plant) plant(R);
  const m = R.m, sp = R.sp, bad = [];
  const put = (p, units) => {
    [0x00ab53f8, p + 0x10, 0].forEach((v, i) => m.w32(u32(p + 4 * i), v));
    [1, 0, units.length, units.length + 1].forEach((v, i) => m.w16(u32(p + 0x10 + 2 * i), v));
    m.w32(u32(p + 0x18), u32(p + 0x20));
    [...units, 0].forEach((v, i) => m.w16(u32(p + 0x20 + 2 * i), v));
  };
  let found = 0;
  d.rows.forEach(([x, y, from, want], i) => {
    put(d.at, x);
    put(u32(d.at + 0x100), y);
    R.sp = sp;
    const got = u32(R.call(0x0097c380, d.at, u32(d.at + 0x100), from, 0));
    if (got !== want) bad.push([i, got, want]);
    if (want !== 0xffffffff) found++;
  });
  const end = [m.brk, m.arena.live, R.env.rand, require('crypto').createHash('sha256').update(m.heapBytes()).digest('hex')];
  if (JSON.stringify(end) !== JSON.stringify([d.brk, d.live, d.rand, d.heap])) bad.push('the heap or the counters after them');
  return { bad, found, of: d.rows.length };
}
const noMade = !fs.existsSync(path.join(OUT, 'made.json')) && 'no made.json';
test('0097c380 without regard to capitals: 3,000 made pairs, the heap after them', { skip: noMade }, () => {
  const r = made();
  assert.deepStrictEqual(r.bad.slice(0, 5), []);
  assert.ok(r.found > 500 && r.found < r.of - 500);
});

// faults the recorded calls do not show, these texts do
const MADE = [
  ['found = CRT.wcscoll(m, a, b) === 0;', 'found = CRT.wcscoll(m, a, b) >= 0;', DAYF],
  ['m.w16(u32(a + 2 * k), sa);\n      m.w16(u32(b', 'm.w16(u32(b', DAYF],
  ['w >= 0x61 && w <= 0x7a ?', 'w >= 0x61 && w <= 0x79 ?', OWNF],
  ['w <= 0xfd && w !== 0xf7)', 'w <= 0xfd)', OWNF],
];
test('faults planted in the search are reported by the made texts', { skip: noUnits || noMade }, () => {
  const left = MADE.filter(([from, to, f]) => {
    const r = limited(() => made(plantAll(variant(from, to, f))));
    return !r.stopped && r.bad.length === 0;
  });
  assert.deepStrictEqual(left.map(x => x[1]), []);
  assert.ok(unitsBad(variant(MADE[2][0], MADE[2][1])).length === 1 && unitsBad(variant(MADE[3][0], MADE[3][1])).length === 1);
});
