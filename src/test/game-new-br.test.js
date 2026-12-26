// W2C-BR: the small ports of src/game/game-new-br.js, and the branches a new
// game takes in ports of other files (EDITED below; docs/game-w2c.md, section
// 10) against the original:
//  - each original call recorded by tools/game-oracle/w2cbr_cases.py runs as
//    ported, whole: 0 differences at the return (heap, .data, the allocator,
//    the counters, the frame down to what the way out gives back, the whole
//    stack above the call, and eax). The calls of functions nobody had ported
//    when it was recorded (its FRONTIER) are compared at their entry and put;
//  - steps of the samples `setup` and `later`: no differences or errors, none
//    stops at a port of these files;
//  - faults planted on the paths the recorded calls take are reported.
// The default run takes the calls that cover a branch edge and every
// SAMPLE-th of the others; NEWBR_FULL=1 takes all of them.
// Heavy (replays of the samples' records): run it alone through heavy.sh.
// Skipped without the exe-derived records (copy/, not in git).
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
const NB = require('../game/game-new-br.js');
const { withRegs } = require('../game/game-rules-base.js');
const regsOf = meta => (meta.regs ? { eax: meta.regs.eax, ebx: meta.regs.ebx, ebp: meta.regs.ebp, esi: meta.regs.esi, edi: meta.regs.edi } : {});
const STEPS_DIR = path.join(ROOT, 'copy', 'game-oracle', 'w2c', 'steps');

// the ports of other files run on this recording's calls, by file
const EDITED = {
  'game-day-m22.js': [0x007f6190, 0x007f73d0, 0x007f7810],
  'game-day-md1.js': [0x007d71c0, 0x006096f0],
  'game-day-md3.js': [0x007af180],
  'game-day-mdx.js': [0x007ff750, 0x008042a0, 0x0075ce60, 0x00811b40, 0x008b9ac0, 0x008184a0, 0x008b3940, 0x008b41e0, 0x007da4a0, 0x007d8a20, 0x007d79c0, 0x0080bce0, 0x007f1d50, 0x007d7dd0, 0x007d6390, 0x00803840],
  'game-day-mov.js': [0x006aaed0, 0x006c7790, 0x0076bbc0, 0x007680e0, 0x005e7960],
  'game-day-qkm.js': [0x005ed6a0],
  'game-day-s07.js': [0x006bae60, 0x007a7150, 0x008017b0, 0x0062c070, 0x00615d60, 0x008b37b0],
  'game-day-s08.js': [0x004252a0, 0x00803630, 0x0065ae50, 0x00659c20, 0x0061edb0, 0x007dad20, 0x0075d3b0, 0x007990b0, 0x007ffd30, 0x007fe2e0],
  'game-day-s09.js': [0x007e4860, 0x008055d0, 0x007e2ba0, 0x0081e730, 0x007e2900, 0x007e67c0, 0x007e8e20, 0x007e93d0, 0x007e6550, 0x007ed3e0, 0x007ed610, 0x007ed960, 0x0081dbe0, 0x007baf40, 0x008b5760, 0x008b5ad0],
  'game-day-s10.js': [0x0089e390, 0x00559810, 0x007a80a0],
  'game-day-sm1.js': [0x0071c7a0, 0x0060d050, 0x0080dcf0, 0x0080b700, 0x0075cfa0],
  'game-day-sm2.js': [0x0088f710],
  'game-day-trn.js': [0x006d6700],
  'game-day-wg.js': [0x007d71c0],
  'game-matchday-b4a.js': [0x00609ae0],
  'game-matchday-b5.js': [0x006de250],
  'game-matchday.js': [0x0097c380, 0x00796d00, 0x00732280],
};
const SPEC = Object.assign({}, NB.SPEC);
for (const [f, l] of Object.entries(EDITED)) for (const a of l) SPEC[a] = require('../game/' + f).SPEC[a];

const u32 = v => v >>> 0;
const hx = a => (+a).toString(16).padStart(8, '0');
const MINE = new Set(Object.keys(NB.PORTS).map(hx));
const line = r => `${r.call}/${r.callee} @${r.n}: ${r.status} ${r.at || ''} ${r.error || r.diffs || ''}`;
const has = s => fs.existsSync(path.join(STEPS_DIR, s, 'index.json'));

const FULL = !!process.env.NEWBR_FULL;
const SAMPLE = 8;

test('game-new-br.js: every port has a SPEC entry', () => {
  assert.deepStrictEqual(Object.keys(NB.PORTS).filter(a => !NB.SPEC[a]), []);
});

// ---- the recorded calls (w2cbr_cases.py) ------------------------------------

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
  const save = name.replace(/(?<=setup|later)[a-z]$/, '');       // (a second recording of a sample has a letter after it)
  const DIR = path.join(STEPS_DIR, save);
  const CDIR = path.join(process.env.NEWBR_DIR || path.join(ROOT, 'copy', 'game-oracle', 'w2cbr'), name);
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
  for (const [a, f] of Object.entries(NB.PORTS)) R.ports.set(Number(a), f);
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
// frames aligned to 8: [locals, pushes] in the record
const depthOf = (d, E) => (Array.isArray(d) ? E - ((((E - 4) & ~7) >>> 0) - d[0] - 4 * d[1]) : d);

// one recorded call: from its pre to its post, the calls nobody ported
// spliced; one working copy per step. Every record is a change from the
// step's pre record.
// a stop at code nobody ported is allowed outside the functions taken here
// (their sizes: w2cbr_cases.py); such a call is counted, not compared
const SIZES = [...fs.readFileSync(path.join(ROOT, 'tools', 'game-oracle', 'w2cbr_cases.py'), 'utf8').split('# not ported')[0].matchAll(/0x([0-9a-f]{8}): (\d+)/g)]
  .map(x => [parseInt(x[1], 16), +x[2]]);
const outside = at => /^[0-9a-f]{8}$/.test(at) && !SIZES.some(([a, n]) => parseInt(at, 16) >= a && parseInt(at, 16) < a + n);
const works = new Map();
const HITS = new Set();
function runOne(cs, name, rec, plant) {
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
      if (sd.length) bad.push(`${x.name}: frame bytes differ at ${sd.slice(0, +process.env.NEWBR_BYTES || 8).map(a => inFrame(parseInt(a, 16))).join(' ')}`);
      load(x.name + '-post');
      loadInto(R2, state(), R2.sp);
      // what it changed in its callers' locals
      const g1 = wk.W.regions.stack;
      above.forEach((v, i) => { const w = g1.buf[from - g1.lo + i]; if (w !== v || left(u32(from + i))) R2.m.w8(u32(from + i), w); });
      return wk.W.meta.eax >>> 0;
    });
  }
  const undo = plant ? plant(R) : null;
  const HIT = plant ? plant.HIT : NB.HIT;
  if (plant) HIT.clear();
  for (const l of NB.HIT) HITS.add(l);
  NB.HIT.clear();
  let eax;
  try { eax = withRegs(R, regsOf(meta), () => R.call(fn, meta.ecx >>> 0, ...meta.args.slice(0, nargs))); } catch (e) {
    if (process.env.NEWBR_DEBUG) console.log(name, e.stack.split('\n').slice(0, 12).join('\n'));
    // blocks left for the second part of this work, in functions taken here
    if (outside(stopOf(e)) && !bad.length) return { later: stopOf(e), diffs: 0, first: [], same: [], bad };
    return { stopped: stopOf(e), diffs: 1, first: [], same: [], bad };
  } finally { if (undo) undo(); }
  if (next !== fr.length) bad.push(`${name}: ${next} spliced calls, the original makes ${fr.length}`);
  load(name + '-post');
  const d = diffFast(wk.W, R, (((eax >>> 0) ^ (wk.W.meta.eax >>> 0)) & (EAX[rec.fn] === undefined ? -1 : EAX[rec.fn])) !== 0);
  const depth = depthOf(rec.depth, E);
  const sd = stackDiff(wk.W, R, u32(E - depth), E).concat(stackDiff(wk.W, R, u32(E + 4), top));
  if (sd.length) bad.push(`${name}: frame bytes differ at ${sd.slice(0, +process.env.NEWBR_BYTES || 8).map(a => at(a) + (process.env.NEWBR_BYTES ? ':' + R.m.u8(parseInt(a, 16)).toString(16) + '/' + wk.W.regions.stack.buf[parseInt(a, 16) - wk.W.regions.stack.lo].toString(16) : '')).join(' ')}`);
  return { diffs: d.n + bad.length, first: d.first, same: d.same, eax: eax >>> 0, want: wk.W.meta.eax >>> 0, bad };
}

const SAVES = (process.env.NEWBR_SETS || 'setupb,setupc,setupd,setupf,laterb,laterc,laterd,laterf,laterg,laterh,lateri,laterm,latern').split(',').map(caseSet);
const show = (name, r) => `${name}: ${r.stopped || ''} ${r.diffs} ${JSON.stringify(r.first)} ${JSON.stringify(r.same)} eax ${hx(r.eax || 0)} want ${hx(r.want || 0)} ${(r.bad || []).join('; ')}`;
// the fixed sample: the calls listed in the index as covering a new
// branch edge, and every SAMPLE-th of the others
const ONLY = process.env.NEWBR_ONLY && new RegExp(process.env.NEWBR_ONLY);
// (calls of other earlier ports were recorded too: not this file's to test)
const LATER = {};
const pickOf = all => Object.keys(all).filter((n, i) => !LATER[n] && SPEC[parseInt(all[n].fn, 16)] && (ONLY ? ONLY.test(n) : FULL || all[n].cover || i % SAMPLE === 0));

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
    assert.deepStrictEqual(bad.slice(0, +process.env.NEWBR_SHOW || 20), []);
  });
}

// ---- the steps ---------------------------------------------------------------

// steps that take the new branches (their numbers in the sample)
const STEPS = JSON.parse(process.env.NEWBR_STEPS || 'null') || {
  setup: ['0080dcf0', '0081e730', '007e8e20', '007ed960', '007ed610', '0088f710', '007e6550', '008b5760', '0075ce60', '0075d3b0', '004252a0', '0071c7a0'],
  later: ['0081e730', '007e2900', '007e2ba0', '007f7810', '0061c970', '007e93d0', '008050c0'],
};

for (const [save, only] of Object.entries(STEPS)) {
  test(`${save}: the steps of those functions: no differences or errors, none stops at a port of this file`,
    { skip: !has(save) && 'no ' + save }, () => {
      const rows = W2S.runSave(save, { only: new Set(only), stepsDir: STEPS_DIR }).rows;
      const bad = rows.filter(r => r.status === 'diff' || r.status === 'error' || r.status === 'no-post' ||
        (r.status === 'stopped' && MINE.has(r.at)));
      assert.deepStrictEqual(bad.map(line), []);
      const by = {};
      for (const r of rows) if (r.status !== 'ok') by[r.at] = (by[r.at] || 0) + 1;
      console.log(save, 'ok', rows.filter(r => r.status === 'ok').length, JSON.stringify(by));
    });
}

// ---- reverse checks ------------------------------------------------------------

const OWNF = 'game-new-br.js';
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
  f.HIT = mod.HIT || new Set();                             // (the match-day files keep no labels)
  return f;
};

const PLANTS = [
  // this file's
  ["m.w8(u32(p + 0x12), k);", "m.w8(u32(p + 0x12), k + 1);"],
  ['> 0x7d3 ? 1 : 0', '> 0x7d3 ? 0 : 1'],
  ['if (first(4)) {', 'if (first(8)) {'],
  // the branches in the other files: a number taken, a day's slot, a bound
  ["m.w16(COUNT, m.u16(COUNT) + 1);", "m.w16(COUNT, m.u16(COUNT) + 2);", 'game-day-mdx.js'],
  ["m.u8(u32(m.u32(u32(o + 0x18)) + 0x24)) === 1) {\n        h('7a80');", "m.u8(u32(m.u32(u32(o + 0x18)) + 0x24)) === 2) {\n        h('7a80');", 'game-day-mdx.js'],
  ["i32(v) > m.i32(u32(S + 0x1c))", "i32(v) < m.i32(u32(S + 0x1c))", 'game-day-mdx.js'],
  ["& 0xff) !== 0 ? 5 : 3;", "& 0xff) !== 0 ? 4 : 3;"],
  ["u32(E - 0x24), 0x006dd820,", "u32(E - 0x20), 0x006dd820,", 'game-matchday-b5.js'],
  ["m.w8(u32(x + 0x2c), slot);", "m.w8(u32(x + 0x2c), slot + 1);", 'game-day-s09.js'],
  ["most = gap > 2 ? 5 : gap === 2 ? 3 : 1", "most = gap > 2 ? 5 : gap === 2 ? 4 : 1", 'game-day-s09.js'],
  ["m.u8(u32(a + 0x11)) + 2 * v - 2", "m.u8(u32(a + 0x11)) + 2 * v - 1", 'game-day-s09.js'],
  ["if (k === u32(len(NAME) - len(A)) && k !== NONE) {", "if (k === u32(len(NAME) - len(A) + 1) && k !== NONE) {", 'game-day-s09.js'],
  ["m.w8(u32(taken + far), 1); m.w8(u32(taken + k), 1);", "m.w8(u32(taken + k), 1);", 'game-day-s09.js'],
  ["const v = c.A(RAND, RNG, 3); r.ebx = lo(v, v + 2);", "const v = c.A(RAND, RNG, 3); r.ebx = lo(v, v + 1);", 'game-day-m22.js'],
  ["> 0x1e46) return says(4);", "> 0x1e46) return says(3);", 'game-day-s08.js'],
  ["v = v + K(small());", "v = v - K(small());", 'game-day-mov.js'],
  // two teams equal but for their place
  ["r.ebx = 4 * i;\n            c.X(t, 0x28, u32(m.u32(u32(t + 4)) + 4 * i));", "r.ebx = 4 * i;\n            c.X(t, 0x28, u32(m.u32(u32(t + 4)) + 4 * i + 4));", 'game-day-m22.js', '007f6190'],
  ["k === 2 ? 1 : k < 2 ? 8 : 9", "k < 2 ? 8 : 9", 'game-day-s10.js'],
  ["mood === 0 ? 0x00adb608", "mood === 1 ? 0x00adb608", 'game-day-mov.js'],
  ["u32(i16(plb) - i16(pla))", "u32(i16(pla) - i16(plb))", 'game-day-mdx.js', '008042a0'],
  ["cut(0x14, 0x18c, 0x00beaea0, 0x006bb950)", "cut(0x14, 0x184, 0x00beaea0, 0x006bb950)", 'game-day-s07.js'],
];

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
        const r = runOne(cs, n, all[n], plantAll(p.mod));
        p.calls++;
        if (r.diffs || r.later) { p.by = cs.save + ' ' + n; console.log(p.fn, 'reported by', p.by, r.stopped ? '(stopped: ' + r.stopped + ')' : '', JSON.stringify(p.to)); }
      }
    }
  }
  assert.deepStrictEqual(left.filter(p => !p.by).map(p => `${p.fn} (${p.calls} calls) ${p.to}`), []);
  assert.deepStrictEqual(wrong, [], 'unplanted');
});
