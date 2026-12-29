// W2C: the functions the first season's second half (days 66 to 179 of 2004)
// added or changed, call by call against the original (docs/game-w2c.md,
// section 27). game-day-se5.test.js compares whole passes at their end; what a
// function works out for a message that nobody reads is gone by then, so here:
//  - each original call recorded by tools/game-oracle/w2cse_cases.py runs as
//    ported, whole: 0 differences at the return (heap, .data, the allocator,
//    the counters, the frame down to what the way out gives back, the whole
//    stack above the call, and eax);
//  - faults planted in the functions a whole pass does not judge are reported.
// Heavy: run it alone through heavy.sh. Skipped without the recordings
// (copy/game-oracle/w2c/season/s5 and copy/game-oracle/w2cse; not in git).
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
const { withRegs } = require('../game/game-rules-base.js');
const regsOf = meta => (meta.regs ? { eax: meta.regs.eax, ebx: meta.regs.ebx, ebp: meta.regs.ebp, esi: meta.regs.esi, edi: meta.regs.edi } : {});
const STEPS_DIR = process.env.CM_S5_STEPS || path.join(ROOT, 'copy', 'game-oracle', 'w2c', 'season', 's5');
const CALLS_DIR = path.join(ROOT, 'copy', 'game-oracle', 'w2cse');
const FILES = ['clb', 'mdx', 'r4', 's07', 's08', 's09', 's10', 'se3', 'shl', 'sm1', 'tre'].map(x => `game-day-${x}.js`)
  .concat(['game-db-managers.js', 'game-matchday-b6.js', 'game-rules-files.js']);
const SPEC = Object.assign({}, ...FILES.map(f => require('../game/' + f).SPEC));

const u32 = v => v >>> 0;
const hx = a => (+a).toString(16).padStart(8, '0');
const has = s => fs.existsSync(path.join(STEPS_DIR, s, 'index.json'));

// ---- the recorded calls (w2cse_cases.py) ------------------------------------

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
  const CDIR = path.join(CALLS_DIR, name);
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
const LOW = { none: 0, void: 0, f64: 0, u8: 0xff, u16: 0xffff };
const EAX = Object.fromEntries(Object.entries(SPEC).filter(([, x]) => (x.ret === null ? 'none' : x.ret) in LOW).map(([a, x]) => [hx(a), LOW[x.ret === null ? 'none' : x.ret]]));
// frames aligned to 8: [locals, pushes] in the record
const depthOf = (d, E) => (Array.isArray(d) ? E - ((((E - 4) & ~7) >>> 0) - d[0] - 4 * d[1]) : d);

// one recorded call: from its pre to its post, the calls nobody ported
// spliced; one working copy per step. Every record is a change from the
// step's pre record.
const works = new Map();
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
      if (sd.length) bad.push(`${x.name}: frame bytes differ at ${sd.slice(0, +process.env.SE5_BYTES || 8).map(a => inFrame(parseInt(a, 16))).join(' ')}`);
      load(x.name + '-post');
      loadInto(R2, state(), R2.sp);
      // what it changed in its callers' locals
      const g1 = wk.W.regions.stack;
      above.forEach((v, i) => { const w = g1.buf[from - g1.lo + i]; if (w !== v || left(u32(from + i))) R2.m.w8(u32(from + i), w); });
      return wk.W.meta.eax >>> 0;
    });
  }
  const undo = plant ? plant(R) : null;
  let eax;
  try { eax = withRegs(R, regsOf(meta), () => R.call(fn, meta.ecx >>> 0, ...meta.args.slice(0, nargs))); } catch (e) {
    if (process.env.SE5_DEBUG) console.log(name, e.stack.split('\n').slice(0, 12).join('\n'));
    return { stopped: stopOf(e), diffs: 1, first: [], same: [], bad };
  } finally { if (undo) undo(); }
  if (next !== fr.length) bad.push(`${name}: ${next} spliced calls, the original makes ${fr.length}`);
  load(name + '-post');
  const d = diffFast(wk.W, R, (((eax >>> 0) ^ (wk.W.meta.eax >>> 0)) & (EAX[rec.fn] === undefined ? -1 : EAX[rec.fn])) !== 0);
  const depth = depthOf(rec.depth, E);
  const sd = stackDiff(wk.W, R, u32(E - depth), E).concat(stackDiff(wk.W, R, u32(E + 4), top));
  if (sd.length) bad.push(`${name}: frame bytes differ at ${sd.slice(0, +process.env.SE5_BYTES || 8).map(a => at(a) + (process.env.SE5_BYTES ? ':' + R.m.u8(parseInt(a, 16)).toString(16) + '/' + wk.W.regions.stack.buf[parseInt(a, 16) - wk.W.regions.stack.lo].toString(16) : '')).join(' ')}`);
  return { diffs: d.n + bad.length, first: d.first, same: d.same, eax: eax >>> 0, want: wk.W.meta.eax >>> 0, bad };
}

const PASSES = fs.existsSync(CALLS_DIR) ? fs.readdirSync(CALLS_DIR).filter(x => /^new-p\d+$/.test(x) && fs.existsSync(path.join(CALLS_DIR, x, 'index.json'))).sort() : [];
const SETS = PASSES.map(caseSet);
const show = (name, r) => `${name}: ${r.stopped || ''} ${r.diffs} ${JSON.stringify(r.first)} ${JSON.stringify(r.same)} eax ${hx(r.eax || 0)} want ${hx(r.want || 0)} ${(r.bad || []).slice(0, 3).join(' | ')}`;
const ONLY = process.env.SE5_ONLY && new RegExp(process.env.SE5_ONLY);

test('the recordings are there', { skip: !PASSES.length && 'no ' + CALLS_DIR }, () => { assert.ok(PASSES.length >= 15, String(PASSES.length)); });

for (const cs of SETS) {
  test(`${cs.save}: each recorded call gives 0 differences (heap, .data, the frame, eax)`, { skip: cs.skip }, () => {
    const cases = cs.index().cases, bad = [], seen = {};
    for (const name of Object.keys(cases)) {
      if (ONLY && !ONLY.test(name)) continue;
      const r = runOne(cs, name, cases[name]);
      seen[cases[name].fn] = (seen[cases[name].fn] || 0) + 1;
      if (r.diffs) bad.push(show(name, r));
    }
    console.log(cs.save, 'calls', JSON.stringify(seen), 'bad', bad.length);
    assert.deepStrictEqual(bad.slice(0, +process.env.SE5_SHOW || 20), []);
  });
}

// ---- planted faults -----------------------------------------------------------------

// [file, the line it is in (its text without the indent), the line in its
// place, which of the equal lines (0: the first)]
const PLANTS = process.env.SE5_PLANTS ? JSON.parse(fs.readFileSync(process.env.SE5_PLANTS, 'utf8')) : [
  ['game-day-mdx.js', 'm.w32(u32(E + 0xc), v);', 'm.w32(u32(E + 0xc), u32((v) + 1));'],
  ['game-day-se3.js', 'if (pl() === 0) return;                                                  // untested', 'if (pl() !== 0) return;'],
  ['game-day-se3.js', 'if (LG() === 0 || c.x(LG(), 0x1c, 1) === 0) return;                      // untested', 'if (LG() === 0 || c.x(LG(), 0x1c, 1) !== 0) return;'],
  ['game-day-se3.js', 'const club = r.ebp = c.A(0x004027d0, team, 0);', 'const club = r.ebp = c.A(0x004027d0, team, 1);'],
  ['game-day-se3.js', "if (i16(q) === 0) { h('70c6'); q = u32(div(i16(s), 2)); }", "if (i16(q) !== 0) { h('70c6'); q = u32(div(i16(s), 2)); }"],
  ['game-day-se3.js', 'if (fig === 0) return;                                                   // untested', 'if (fig !== 0) return;', 1],
  ['game-db-managers.js', 'if (E) R.m.w8(u32(E - 4), 1);', 'if (E) R.m.w8(u32(E - 4), (1) ^ 1);'],
  ['game-day-se3.js', "if (kind === 0) { h('a69f'); return; }                                 // untested", "if (kind !== 0) { h('a69f'); return; }"],
  ['game-day-se3.js', 'const td = (o, v) => m.w32(u32(MSG + o), v), b = (o, v) => m.w8(u32(MSG + o), v);', 'const td = (o, v) => m.w32(u32(MSG + o), v), b = (o, v) => m.w8(u32(MSG + o), (v) ^ 1);'],
  ['game-day-se3.js', 'if (tm === 0 || m.u32(u32(tm + 0x9c)) === 0) return;                   // untested', 'if (tm === 0 || m.u32(u32(tm + 0x9c)) !== 0) return;'],
  ['game-day-se3.js', 'if (x === 0 || c.A(0x0074d2e0, x) === 0) return;                       // untested', 'if (x === 0 || c.A(0x0074d2e0, x) !== 0) return;'],
  ['game-day-se3.js', 'const td = (o, v) => m.w32(u32(t + o), v), b = (o, v) => m.w8(u32(t + o), v);', 'const td = (o, v) => m.w32(u32(t + o), v), b = (o, v) => m.w8(u32(t + o), (v) ^ 1);'],
  ['game-day-se3.js', 'if ((kind & 0xff) !== 0) m.w16(u32(t + 0x38), i8(kind));', 'if ((kind & 0xff) !== 0) m.w16(u32(t + 0x38), (i8(kind)) + 1);'],
  ['game-day-s07.js', 'for (let i = 0; i < m.i8(u32(comp + 0x78)); m.w8(I, ++i)) {', 'for (let i = 0; i <= m.i8(u32(comp + 0x78)); m.w8(I, ++i)) {'],
  ['game-day-tre.js', 'm.w8(u32(S + 0x18), of);', 'm.w8(u32(S + 0x18), (of) ^ 1);'],
  ['game-day-se3.js', 'if (part === 0 || m.u32(u32(part + 8)) === 0 || all() === 0) return;     // untested', 'if (part === 0 || m.u32(u32(part + 8)) === 0 || all() !== 0) return;'],
  ['game-day-se3.js', 'if (c.x(m.u32(u32(club + 0x30)), 0x1c, 1) === 0) return;                 // untested', 'if (c.x(m.u32(u32(club + 0x30)), 0x1c, 1) !== 0) return;'],
  ['game-day-se3.js', 'm.w8(u32(many), m.u8(l(0x2e)));', 'm.w8(u32(many), (m.u8(l(0x2e))) ^ 1);'],
  ['game-day-se3.js', 'if (pl() === 0) return;                                          // untested', 'if (pl() !== 0) return;'],
  ['game-day-se3.js', 'm.w16(u32(R.sp - 4), both);', 'm.w16(u32(R.sp - 4), (both) + 1);'],
  ['game-day-se3.js', 'return (both & 0xf80) !== 0 && (both & 0x7f) !== 0 ? 1 : 0;', 'return (both & 0xf80) !== 0 && (both & 0x7f) === 0 ? 1 : 0;'],
  ['game-day-mdx.js', "if (c.A(0x0074d2f0, m.u32(u32(o + 0x10))) === r.ebp) { h('39c1'); m.w8(u32(S + 0x28), 1); }", "if (c.A(0x0074d2f0, m.u32(u32(o + 0x10))) === r.ebp) { h('39c1'); m.w8(u32(S + 0x28), (1) ^ 1); }"],
];

function planted(file, from, to, nth) {
  const p = path.join(SRC, 'game', file), lines = fs.readFileSync(p, 'utf8').split('\n');
  const at = lines.map((l, i) => (l.trim() === from ? i : -1)).filter(i => i >= 0)[nth || 0];
  assert.ok(at >= 0, file + ': ' + from);
  const fn = lines.slice(0, at + 1).map(l => /^  def\((0x[0-9a-f]{8})/.exec(l)).filter(Boolean).pop();
  lines[at] = to;
  const mod = { exports: {} };
  new Function('module', 'require', lines.join('\n')).call({}, mod, q => require(path.join(path.dirname(p), q)));
  return { ports: mod.exports.PORTS, fn: fn && fn[1].slice(2), own: new Set(Object.keys(mod.exports.PORTS).map(hx)) };
}
// (only where the run uses that file's port of the address)
const put = (file, ports) => R => {
  const own = require('../game/' + file).PORTS;
  for (const [a, f] of Object.entries(ports)) if (R.ports.get(Number(a)) === own[a]) R.ports.set(Number(a), f);
  return null;
};

test('planted faults: each is reported by a recorded call', { skip: !PASSES.length && 'no recordings' }, () => {
  const left = [];
  for (const [file, from, to, nth] of PLANTS) {
    const x = planted(file, from, to, nth);
    let by = null, calls = 0;
    for (const near of [true, false]) {
      for (const cs of SETS) {
        const all = cs.index().cases;
        for (const n of Object.keys(all)) {
          if (by || (all[n].fn === x.fn) !== near || !(near || x.own.has(all[n].fn))) continue;
          calls++;
          globalThis.__se5 = () => runOne(cs, n, all[n], put(file, x.ports));
          let r;
          try { r = require('vm').runInThisContext('__se5()', { timeout: 60000 }); } catch (e) { r = { diffs: 1, stopped: e.code || e.message }; }
          if (r.diffs) by = `${cs.save} ${n} ${r.stopped || ''}`;
        }
      }
    }
    console.log(by ? 'reported' : 'MISSED', x.fn, calls, by || '', '|', to.trim().slice(0, 110));
    if (!by) left.push(`${file} ${x.fn}: ${to.trim()}`);
  }
  assert.deepStrictEqual(left, []);
});
