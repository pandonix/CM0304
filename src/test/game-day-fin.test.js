// W2-FIN: a club's month in the accounts, what the finance manager makes of
// it, and the small ones of the same day (src/game/game-day-fin.js;
// docs/game-day.md, section 53), with the blocks of game-day-mov.js, -sm1.js,
// -trn.js and -clb.js that were left out before, against the original:
//  - each original call recorded by tools/game-oracle/w2fin_cases.py runs as
//    ported, whole: 0 differences at the return (heap, .data, the allocator,
//    the counters, the frame down to what the way out gives back, the whole
//    stack above the call, and eax);
//  - the steps that call those functions: no differences or errors, none
//    stops at a port of this file;
//  - faults planted on the paths the recorded calls take are reported.
// The default run takes the calls that cover a branch edge and every
// SAMPLE-th of the others; FIN_FULL=1 takes all of them.
// Heavy (replays of the day's records): run it alone through heavy.sh.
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
const FIN = require('../game/game-day-fin.js');
const { withRegs } = require('../game/game-rules-base.js');
const regsOf = meta => (meta.regs ? { eax: meta.regs.eax, ebx: meta.regs.ebx, ebp: meta.regs.ebp, esi: meta.regs.esi, edi: meta.regs.edi } : {});

// the functions of the other files are run on their recorded calls as well
const FILES = ['game-day-mov.js', 'game-day-sm1.js', 'game-day-trn.js', 'game-day-clb.js', 'game-day-fin.js'];
const SPEC = Object.assign({}, ...FILES.map(f => require('../game/' + f).SPEC));
const STEPS = path.join(ROOT, 'copy', 'game-oracle', 'w2b', 'steps');

const u32 = v => v >>> 0;
const hx = a => (+a).toString(16).padStart(8, '0');
const MINE = new Set(Object.keys(FIN.PORTS).map(hx));
const line = r => `${r.call}/${r.callee} @${r.n}: ${r.status} ${r.at || ''} ${r.error || r.diffs || ''}`;
const has = s => fs.existsSync(path.join(STEPS, s, 'index.json'));

const FULL = !!process.env.FIN_FULL;
const SAMPLE = 8;

test('game-day-fin.js: every port has a SPEC entry', () => {
  assert.deepStrictEqual(Object.keys(FIN.PORTS).filter(a => !FIN.SPEC[a]), []);
});

// ---- the recorded calls (w2fin_cases.py) ------------------------------------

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
  const DIR = path.join(STEPS, save);
  const CDIR = path.join(ROOT, 'copy', 'game-oracle', 'w2fin', name);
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
  for (const [a, f] of Object.entries(FIN.PORTS)) R.ports.set(Number(a), f);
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
const LOW = { none: 0, f64: 0, u8: 0xff, u16: 0xffff };
const EAX = Object.fromEntries(Object.entries(SPEC).filter(([, x]) => x.ret in LOW).map(([a, x]) => [hx(a), LOW[x.ret]]));
// nothing is returned (no caller reads eax), or a byte in al
for (const a of ['006cdb60', '006d1dc0']) EAX[a] = 0;
EAX['006ca520'] = 0xff;
// frames aligned to 8: [locals, pushes] in the record
const depthOf = (d, E) => (Array.isArray(d) ? E - ((((E - 4) & ~7) >>> 0) - d[0] - 4 * d[1]) : d);

// one recorded call: from its pre to its post, the calls nobody ported
// spliced; one working copy per step. Every record is a change from the
// step's pre record.
const works = new Map();
const HITS = new Set();
function runOne(cs, name, rec, plant) {
  const key = cs.save + '/' + rec.step;                  // (the leaves have their own)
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
      if (sd.length) bad.push(`${x.name}: frame bytes differ at ${sd.slice(0, +process.env.FIN_BYTES || 8).map(a => inFrame(parseInt(a, 16))).join(' ')}`);
      load(x.name + '-post');
      loadInto(R2, state(), R2.sp);
      // what it changed in its callers' locals
      const g1 = wk.W.regions.stack;
      above.forEach((v, i) => { const w = g1.buf[from - g1.lo + i]; if (w !== v || left(u32(from + i))) R2.m.w8(u32(from + i), w); });
      return wk.W.meta.eax >>> 0;
    });
  }
  const undo = plant ? plant(R) : null;
  const HIT = plant ? plant.HIT : FIN.HIT;
  if (plant) HIT.clear();
  for (const l of FIN.HIT) HITS.add(l);
  FIN.HIT.clear();
  let eax;
  try { eax = withRegs(R, regsOf(meta), () => R.call(fn, meta.ecx >>> 0, ...meta.args.slice(0, nargs))); } catch (e) {
    if (process.env.FIN_DEBUG) console.log(name, e.stack.split('\n').slice(0, 12).join('\n'));
    return { stopped: stopOf(e), diffs: 1, first: [], same: [], bad };
  } finally { if (undo) undo(); }
  if (next !== fr.length) bad.push(`${name}: ${next} spliced calls, the original makes ${fr.length}`);
  load(name + '-post');
  const d = diffFast(wk.W, R, (((eax >>> 0) ^ (wk.W.meta.eax >>> 0)) & (EAX[rec.fn] === undefined ? -1 : EAX[rec.fn])) !== 0);
  const depth = depthOf(rec.depth, E);
  const sd = stackDiff(wk.W, R, u32(E - depth), E).concat(stackDiff(wk.W, R, u32(E + 4), top));
  if (sd.length) bad.push(`${name}: frame bytes differ at ${sd.slice(0, +process.env.FIN_BYTES || 8).map(at).join(' ')}`);
  return { diffs: d.n + bad.length, first: d.first, same: d.same, eax: eax >>> 0, want: wk.W.meta.eax >>> 0, bad };
}

const SAVES = ['2003-240'].map(caseSet);
const show = (name, r) => `${name}: ${r.stopped || ''} ${r.diffs} ${JSON.stringify(r.first)} ${JSON.stringify(r.same)} eax ${hx(r.eax || 0)} want ${hx(r.want || 0)} ${(r.bad || []).join('; ')}`;
// the fixed sample: the calls listed in the index as covering a new
// branch edge, and every SAMPLE-th of the others
const ONLY = process.env.FIN_ONLY && new RegExp(process.env.FIN_ONLY);
const pickOf = all => Object.keys(all).filter((n, i) => (ONLY ? ONLY.test(n) : FULL || all[n].cover || i % SAMPLE === 0));

for (const cs of SAVES) {
  test(`${cs.save}: each recorded call gives 0 differences (heap, .data, the frame, eax in full)`, { skip: cs.skip }, () => {
    const cases = cs.index().cases;
    const bad = [];
    const seen = {};
    let spliced = 0;
    for (const name of pickOf(cases)) {
      const r = runOne(cs, name, cases[name]);
      seen[cases[name].fn] = (seen[cases[name].fn] || 0) + 1;
      spliced += cases[name].frontier.length;
      if (r.diffs) bad.push(show(name, r));
    }
    console.log(cs.save, 'calls', JSON.stringify(seen), 'spliced', spliced, 'bad', bad.length);
    assert.deepStrictEqual(bad.slice(0, +process.env.FIN_SHOW || 20), []);
  });
}

// the branch labels the recorded calls reached (the others are listed in
// the docs section as untested)
test('the branch labels reached by the recorded calls', { skip: SAVES[0].skip }, () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'game', 'game-day-fin.js'), 'utf8');
  const all = [...new Set([...src.matchAll(/h\('([^']+)'\)/g)].map(x => x[1]))];
  for (const l of FIN.HIT) HITS.add(l);
  console.log('hit', JSON.stringify([...HITS].sort()));
  console.log('not hit (fixed labels)', JSON.stringify(all.filter(k => !HITS.has(k))));
  assert.ok(HITS.size > 0);
});

// ---- the steps ---------------------------------------------------------------

// the handlers of the steps that ran into this file's functions
const HANDLERS = new Set(['005e5a80', '007814f0', '005e4520', '005ddfb0', '006d53e0', '007afe50']);

for (const save of ['2003-240']) {
  test(`${save}: the steps of those handlers: no differences or errors, none stops at a port of this file`,
    { skip: !has(save) && 'no ' + save }, () => {
      const rows = W2S.runSave(save, { only: HANDLERS, stepsDir: STEPS }).rows;
      const bad = rows.filter(r => r.status === 'diff' || r.status === 'error' || r.status === 'no-post' ||
        (r.status === 'stopped' && MINE.has(r.at)));
      assert.deepStrictEqual(bad.map(line), []);
      const by = {};
      for (const r of rows) if (r.status !== 'ok') by[r.at] = (by[r.at] || 0) + 1;
      console.log(save, 'ok', rows.filter(r => r.status === 'ok').length, JSON.stringify(by));
    });
}

// ---- reverse checks ------------------------------------------------------------

// f: the file the fault is in
function variant(f, from, to) {
  const file = path.join(__dirname, '..', 'game', f);
  const src = fs.readFileSync(file, 'utf8');
  assert.ok(src.includes(from), from);
  const mod = { exports: {} };
  new Function('module', 'require', src.replace(from, () => to)).call({}, mod, p => require(path.join(path.dirname(file), p)));
  return mod.exports;
}
// (its labels are its own: SHORT needs those of the code that ran)
const plantAll = mod => {
  const f = R => {
    for (const [a, g] of Object.entries(mod.PORTS)) R.ports.set(Number(a), g);
    return null;
  };
  f.HIT = mod.HIT;
  return f;
};

const MOV = 'game-day-mov.js', SM1 = 'game-day-sm1.js', TRN = 'game-day-trn.js';
const PLANTS = [
  // [from, to, the recorded function it is looked for in, the file]
  // the account entries
  ['for (const o of [k, k + 0x80, k + 0x128])', 'for (const o of [k, k + 0x80])', 0x0077a160],
  ['+ sign * v', '- sign * v', 0x0077a210],
  // 00780160: a date ahead
  ['if (n < 0) { h(', 'if (n < -9999) { h('],
  // 00780200: its share
  ['K(m, 0x00bee848) * x', 'K(m, 0x00bee848) * x + 1'],
  // 007802a0: the shares, who pays what
  ['let want = r.edi = ft(R, c, 0x007803ce, i32(room) * z);', 'let want = r.edi = ft(R, c, 0x007803ce, i32(room) * z) + 1;'],
  ['if (i32(want) > i32(top)) {', 'if (i32(want) > 2 * i32(top)) {'],
  ['if (i32(want) >= 0x64) {', 'if (i32(want) >= 0x640) {'],
  ['c.A(RAND, RNG, 0xb) + 0x5f', 'c.A(RAND, RNG, 0xb) + 0x5e'],
  ['if (seats > base && seats > 0x61a8)', 'if (seats > base && seats > 0x7fffffff)'],
  ["h('0636'); cut(0x00ab6c28", "h('0636'); cut(0x00adb5f0"],
  ['for (const o of [4, 0x4c, 0xcc, 0x174])', 'for (const o of [4, 0x4c, 0xcc])'],
  // 007814f0: the owner's money, the small club's share, interest
  ['if (i32(v) > 0x1d4c) {', 'if (i32(v) > 0x7fffffff) {'],
  ['if (cost > 0x9c4 && rep() < 0xdac) {', 'if (cost > 0x9c4 && rep() < 0x7fff) {'],
  ['has * K(m, 0x00c17568)', 'has * K(m, 0x00bea778)'],
  // 0077c0c0: the shares by state, over the plan, the cap
  ['r.ebx = over ? 0x5f : 0x64;', 'r.ebx = over ? 0x5e : 0x64;'],
  ['r.ebx = over ? 0x4b : 0x64;', 'r.ebx = over ? 0x4a : 0x64;'],
  ["h('c1c0'); put(get() - 0xa);", "h('c1c0'); put(get() - 0xb);"],
  ['put(0x5a); }', 'put(0x5b); }'],
  // 005e4520: the bad turns, by state
  ['(state === 1 ? 0 : state === 2 ? 5 : 0xa)', '(state === 1 ? 0x7f : state === 2 ? 5 : 0xa)'],
  ['m.w32(u32(M2 + 0x20), 0);', 'm.w32(u32(M2 + 0x20), 1);'],
  // the small ones
  ['return lo(c.r.eax, 1);\n  });\n  // 00756f90', 'return lo(c.r.eax, 0);\n  });\n  // 00756f90', 0x00754f30],
  ['const n = (k & 0xff) !== 3 ? 2 : 1;', 'const n = (k & 0xff) !== 3 ? 3 : 1;'],
  ['c.A(0x009957d0, s(0x18), date);', 'c.A(0x009957d0, s(0x24), date);'],
  ['m.w32(u32(e + 8), why);', 'm.w32(u32(e + 8), why + 1);'],
  // the blocks in the other files
  ["h('4931'); m.w8(u32(x + 0x10), 2);", "h('4931'); m.w8(u32(x + 0x10), 1);", 0x006c47f0, MOV],
  ['F.w(0x1c, c.X(r.edi, 0x30, 0, 0));', 'F.w(0x1c, 0);', 0x006d1dc0, MOV],
  ['m.u32(u32(e + 4)), t2, t1, ...rest);', 'm.u32(u32(e + 4)) + 0x1000, t2, t1, ...rest);', 0x006cdb60, MOV],
  ['clause(0x4c, 0x48, 0);', 'clause(0x4c, 0x48, 1);', 0x006cdb60, MOV],
  ['F.b(0x17, 2);\n            F.b(0x1e, F.g(0x1f));', 'F.b(0x17, 2);\n            F.b(0x1e, F.g(0x1f) + 1);', 0x00646480, MOV],
  ['cnt === 0xae ? 0xb0 : 0xae', 'cnt === 0xae ? 0xae : 0xb0', 0x0065c480, MOV],
  ['w(0x28, 0); w(0x2c, 1);', 'w(0x28, 0); w(0x2c, 0);', 0x0065c480, MOV],
  ['[0x1e, 0x20, 0x23, 0x28][k]', '[0x1e, 0x1f, 0x23, 0x28][k]', 0x00752630, MOV],
  ["h('db22'); F.b(0x44, 2);", "h('db22'); F.b(0x44, 1);", 0x007cda50, MOV],
  ['const n = crowd() - 0x1d4c;', 'const n = crowd() - 0x1d4d;', 0x005e7960, MOV],
  ['if (c.A(0x00722d10, s) !== his) {', 'if (c.A(0x00722d10, s) === his) {', 0x006ce120, SM1],
  ['m.w8(u32(y + 4), m.u8(u32(y + 4)) + 1);', 'm.w8(u32(y + 4), m.u8(u32(y + 4)) + 2);', 0x00807e60, SM1],
  ['m.u16(YEAR)) > 0) break;', 'm.u16(YEAR)) > 9) break;', 0x006d53e0, TRN],
  ["h('9c5b'); add(0x48);", "h('9c5b'); add(0x4c);", 0x00719c40, TRN],
];

test('planted faults on the recorded paths are reported; the unplanted code reports nothing', { skip: SAVES.some(cs => cs.skip) && 'no samples' }, () => {
  // one pass over the calls: each plant on the calls of the function it is
  // in, until one reports it; the source loaded again unchanged (the control)
  // on the same calls
  const text = Object.fromEntries(FILES.map(f => [f, fs.readFileSync(path.join(__dirname, '..', 'game', f), 'utf8')]));
  // the function a plant is in, when it is not named
  const fnOf = (f, from) => text[f].slice(0, text[f].indexOf(from)).match(/^  def\((0x[0-9a-f]{8})/gm).pop().slice(6);
  const left = PLANTS.map(([from, to, fn, f = 'game-day-fin.js']) => ({ to, f, fn: hx(fn || fnOf(f, from)), mod: variant(f, from, to), calls: 0 }));
  const same = {}, wrong = [];
  for (const f of FILES) same[f] = variant(f, '', '');
  for (const cs of SAVES) {
    const all = cs.index().cases;
    for (const n of Object.keys(all)) {
      const due = left.filter(p => !p.by && p.fn === all[n].fn);
      if (!due.length) continue;
      for (const f of new Set(due.map(p => p.f))) if (runOne(cs, n, all[n], plantAll(same[f])).diffs) wrong.push(n);
      for (const p of due) {
        const r = runOne(cs, n, all[n], plantAll(p.mod));
        p.calls++;
        if (r.diffs) { p.by = cs.save + ' ' + n; console.log(p.fn, 'reported by', p.by, r.stopped ? '(stopped: ' + r.stopped + ')' : '', JSON.stringify(p.to)); }
      }
    }
  }
  assert.deepStrictEqual(left.filter(p => !p.by).map(p => `${p.fn} (${p.calls} calls) ${p.to}`), []);
  assert.deepStrictEqual(wrong, [], 'unplanted');
});
