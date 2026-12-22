// W2-TRN: 0078f8b0, 006da2c0, 006db8b0, 006dc310, 007155d0 and the
// functions under them (src/game/game-day-trn.js; docs/game-day.md,
// section 45) against the original:
//  - each original call recorded by tools/game-oracle/w2trn_cases.py (under
//    the steps of 222, 222-d226, 222-d231 that stopped at them) runs as
//    ported, the calls of functions nobody ported taken from the record: 0
//    differences at each entry of those (heap, .data, the allocator, the
//    counters, the stack from the pushed arguments up, the callers' frames
//    too) and at the return (the same, the frame down to what the way
//    out gives back, and eax);
//  - the steps that call those functions: no differences or errors, none
//    stops at a port of this file;
//  - faults planted on the paths the recorded calls take are reported.
// The default run takes the calls that cover a branch edge and every
// SAMPLE-th of the others; TRN_FULL=1 takes all of them.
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
const TRN = require('../game/game-day-trn.js');
const { withRegs } = require('../game/game-rules-base.js');
const regsOf = meta => (meta.regs ? { eax: meta.regs.eax, ebx: meta.regs.ebx, ebp: meta.regs.ebp, esi: meta.regs.esi, edi: meta.regs.edi } : {});

const u32 = v => v >>> 0;
const hx = a => (+a).toString(16).padStart(8, '0');
const MINE = new Set(Object.keys(TRN.PORTS).map(hx));
const line = r => `${r.call}/${r.callee} @${r.n}: ${r.status} ${r.at || ''} ${r.error || r.diffs || ''}`;
const has = s => fs.existsSync(path.join(W2S.STEPS_DIR, s, 'index.json'));

const FULL = !!process.env.TRN_FULL;
const SAMPLE = 8;

test('game-day-trn.js: every port has a SPEC entry', () => {
  assert.deepStrictEqual(Object.keys(TRN.PORTS).filter(a => !TRN.SPEC[a]), []);
});

// ---- the recorded calls (w2trn_cases.py) ------------------------------------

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
function caseSet(save) {
  const DIR = path.join(W2S.STEPS_DIR, save);
  const CDIR = path.join(ROOT, 'copy', 'game-oracle', 'w2trn', save);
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
  return { save, skip, index, baseState, CDIR };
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
  for (const [a, f] of Object.entries(TRN.PORTS)) R.ports.set(Number(a), f);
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

// what of eax is not compared, with the reason
//  nothing is returned: no caller reads eax (its next use of eax is a load)
//  or it holds a byte in al, and the callers test al
const EAX = Object.fromEntries([
  ...['00719d40', '0067e1a0', '006c1d20', '0064a9d0', '00581e70', '006c4c70', '006c8bd0', '007141c0', '0064c0b0', '006dc250', '006c59b0'].map(a => [a, 0]),
  ...['006ca520', '006c7910', '006c50e0', '006c1460', '00719b10', '006dc310', '00584300', '0064f3a0', '00640630', '00807c20'].map(a => [a, 0xff])]);
// a function not ported that a call reaches (after a spliced one): compared up
// to there. 0064ff5f: game-day-med.js; 0063feac: game-day-mor.js; 006d9e6b: here;
// 00584040: a message's vf nobody ported
const NEXT = new Set(['0064ff5f', '0063feac', '006d9e6b', '00584040']);
// .data 00d516e1 .. e3: the dead stack in a table entry of 007597d0
// (game-matchday-b4a.js), which the ports do not leave
const D516 = /^\.data 0x00d516e[123]:/;
const only516 = d => d.n === d.first.length && d.first.every(x => D516.test(x));
// frames aligned to 8: [locals, pushes] in the record
const depthOf = (d, E) => (Array.isArray(d) ? E - ((((E - 4) & ~7) >>> 0) - d[0] - 4 * d[1]) : d);

// one recorded call: from its pre to its post, the calls nobody ported
// spliced; one working copy per step. Every record is a change from the
// step's pre record.
const works = new Map();
const HITS = new Set();
function runOne(cs, name, rec, plant) {
  const key = cs.save + '/' + rec.step;
  if (!works.has(key)) { works.clear(); works.set(key, work(cs.baseState(rec.step))); }
  const wk = works.get(key);
  const base = cs.baseState(rec.step);
  const state = () => Object.assign({}, wk.W, { files: new Map(base.files), finds: base.finds, vfs: base.vfs });
  const load = f => { wk.reset(); wk.put(read(path.join(cs.CDIR, f + '.cmgs'))); };
  load(name + '-pre');
  const st = state();
  const meta = st.meta;
  const { R } = runtime(st);
  const fn = parseInt(rec.fn, 16);
  const nargs = TRN.SPEC[fn].args;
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
      if (d.n && !only516(d)) bad.push(`${x.name}: ${d.n} at entry ${JSON.stringify(d.first)} ${JSON.stringify(d.same)}`);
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
      if (sd.length) bad.push(`${x.name}: frame bytes differ at ${sd.slice(0, +process.env.TRN_BYTES || 8).map(a => inFrame(parseInt(a, 16))).join(' ')}`);
      load(x.name + '-post');
      loadInto(R2, state(), R2.sp);
      // what it changed in its callers' locals
      const g1 = wk.W.regions.stack;
      above.forEach((v, i) => { const w = g1.buf[from - g1.lo + i]; if (w !== v || left(u32(from + i))) R2.m.w8(u32(from + i), w); });
      return wk.W.meta.eax >>> 0;
    });
  }
  if (plant) plant(R);
  const HIT = plant ? plant.HIT : TRN.HIT;
  if (plant) HIT.clear();
  for (const l of TRN.HIT) HITS.add(l);
  TRN.HIT.clear();
  let eax;
  try { eax = withRegs(R, regsOf(meta), () => R.call(fn, meta.ecx >>> 0, ...meta.args.slice(0, nargs))); } catch (e) {
    if (process.env.TRN_DEBUG) console.log(name, e.stack.split('\n').slice(0, 12).join('\n'));
    return { stopped: stopOf(e), diffs: 1, first: [], same: [], bad };
  }
  if (next !== fr.length) bad.push(`${name}: ${next} spliced calls, the original makes ${fr.length}`);
  load(name + '-post');
  const d = diffFast(wk.W, R, (((eax >>> 0) ^ (wk.W.meta.eax >>> 0)) & (EAX[rec.fn] === undefined ? -1 : EAX[rec.fn])) !== 0);
  const depth = depthOf(rec.depth, E);
  const sd = stackDiff(wk.W, R, u32(E - depth), E).concat(stackDiff(wk.W, R, u32(E + 4), top));
  if (sd.length) bad.push(`${name}: frame bytes differ at ${sd.slice(0, +process.env.TRN_BYTES || 8).map(at).join(' ')}`);
  return { diffs: d.n + bad.length, first: d.first, same: d.same, eax: eax >>> 0, want: wk.W.meta.eax >>> 0, bad };
}

const SAVES = ['222', '222-d226', '222-d231'].map(caseSet);
const show = (name, r) => `${name}: ${r.stopped || ''} ${r.diffs} ${JSON.stringify(r.first)} ${JSON.stringify(r.same)} eax ${hx(r.eax || 0)} want ${hx(r.want || 0)} ${(r.bad || []).join('; ')}`;
// the fixed sample: the calls listed in the index as covering a new
// branch edge, and every SAMPLE-th of the others
const pickOf = all => Object.keys(all).filter((n, i) => FULL || all[n].cover || i % SAMPLE === 0);

for (const cs of SAVES) {
  test(`${cs.save}: each recorded call gives 0 differences (heap, .data, the frame, eax in full)`, { skip: cs.skip }, () => {
    const cases = cs.index().cases;
    const bad = [], past = [];
    const seen = {};
    let spliced = 0;
    for (const name of pickOf(cases)) {
      const r = runOne(cs, name, cases[name]);
      seen[cases[name].fn] = (seen[cases[name].fn] || 0) + 1;
      spliced += cases[name].frontier.length;
      if (r.stopped && NEXT.has(r.stopped) && !r.bad.length) past.push(name + ' ' + r.stopped);
      else if (r.diffs) bad.push(show(name, r));
    }
    console.log(cs.save, 'calls', JSON.stringify(seen), 'spliced', spliced, 'bad', bad.length, 'compared up to a function not ported', JSON.stringify(past));
    assert.deepStrictEqual(bad.slice(0, +process.env.TRN_SHOW || 20), []);
  });
}

// the branch labels the recorded calls reached (the others are listed in
// the docs section as untested)
test('the branch labels reached by the recorded calls', { skip: SAVES[0].skip }, () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'game', 'game-day-trn.js'), 'utf8');
  const all = [...new Set([...src.matchAll(/h\('([^']+)'\)/g)].map(x => x[1]))];
  for (const l of TRN.HIT) HITS.add(l);
  console.log('hit', JSON.stringify([...HITS].sort()));
  console.log('not hit (fixed labels)', JSON.stringify(all.filter(k => !HITS.has(k))));
  assert.ok(HITS.size > 0);
});

// ---- the steps ---------------------------------------------------------------

// the handlers of the steps that ran into this file's functions
const HANDLERS = new Set(['005ddfb0', '006a28a0', '006db8b0', '006dc310']);
// a branch nobody ported, reported as an error (game-matchday-b4a.js, 007723d0; two steps of 222-d226)
const NOT_MINE = /007722a0/;

for (const save of ['222', '222-d226', '222-d231']) {
  test(`${save}: the steps of those handlers: no differences or errors, none stops at a port of this file`,
    { skip: !has(save) && 'no ' + save }, () => {
      const rows = W2S.runSave(save, { only: HANDLERS }).rows;
      const bad = rows.filter(r => r.status === 'diff' || (r.status === 'error' && !NOT_MINE.test(r.error)) || r.status === 'no-post' ||
        (r.status === 'stopped' && MINE.has(r.at)));
      assert.deepStrictEqual(bad.map(line), []);
      const by = {};
      for (const r of rows) if (r.status !== 'ok') by[r.at] = (by[r.at] || 0) + 1;
      console.log(save, 'ok', rows.filter(r => r.status === 'ok').length, JSON.stringify(by));
    });
}

// ---- reverse checks ------------------------------------------------------------

function variant(from, to) {
  const file = path.join(__dirname, '..', 'game', 'game-day-trn.js');
  const src = fs.readFileSync(file, 'utf8');
  assert.ok(src.includes(from), from);
  const mod = { exports: {} };
  new Function('module', 'require', src.replace(from, to)).call({}, mod, p => require(path.join(path.dirname(file), p)));
  return mod.exports;
}
// (its labels are its own: SHORT needs those of the code that ran)
const plantAll = mod => {
  const f = R => { for (const [a, g] of Object.entries(mod.PORTS)) R.ports.set(Number(a), g); };
  f.HIT = mod.HIT;
  return f;
};

const PLANTS = [
  // 0078f8b0: the fee of the offer at hand with its sign
  ['const pay = i32(-m.i32(', 'const pay = i32(m.i32('],
  // 006da2c0: the seller left out of the price
  ['x, club, m.u32(A3), m.u32(A4), from) === 0)', 'x, club, m.u32(A3), m.u32(A4), 0) === 0)'],
  // 006db8b0: the answer to an offer accepted
  ['return c.A(0x006daa40, t, o, 0);', 'return c.A(0x006daa40, t, o, 1);'],
  // 006dc310: an offer of today taken at once
  ['m.w32(AT, m.u32(AT) + 1);', 'm.w32(AT, m.u32(AT) + 2);'],
  // 006c3130: the offers' order within a year
  ['return u32(cmpDay(m, u32(a + 8), m.u16(u32(b + 0xc)), m.u16(u32(b + 0xe))));', 'return u32(-cmpDay(m, u32(a + 8), m.u16(u32(b + 0xc)), m.u16(u32(b + 0xe))));'],
  // 006d1140: not marked as asked for
  ['c.A(0x00719d40, x, 2);\n      m.w8(u32(o + 0x3f), 1);', 'c.A(0x00719d40, x, 2);\n      m.w8(u32(o + 0x3f), 0);'],
  // 006d6700: the number of a new offer
  ['m.w32(u32(o + 0x1c), u32(id));', 'm.w32(u32(o + 0x1c), u32(id + 1));'],
  // 006d6700: the person's own function called without the club's team
  ['c.X(vb(m, p, 4), 0x1d8, nation, ...A);', 'c.X(vb(m, p, 4), 0x1d8, 0, ...A);'],
  // 006cee80: what it returns
  ['return m.u32(u32(t + 0xc));', 'return 0;'],
  // 006c7910: the byte not passed on
  ['0x006c2120, t, club, D, m.u32(FLAG)', '0x006c2120, t, club, D, 0'],
  // 007155d0: what is paid now, one more; what is paid later not halved
  ["if (W < price) { h('5961'); tw(0x14, W);", "if (W < price) { h('5961'); tw(0x14, W + 1);"],
  ['w(0x40, div(e < 0 ? 0 : e, 2));', 'w(0x40, e < 0 ? 0 : e);'],
  // 007155d0: another limit for a sum at hand
  ['q >= 0xc350) {', 'q >= 0x1c350) {'],
  // 007155d0: the square of the rest in thousands
  ['a = div(Math.imul(a, a), 2); }', 'a = div(a, 2); }'],
  // 007155d0: parts of 6 months
  ['i8(Math.imul(div(k, 6), 6))', 'i8(Math.imul(div(k, 5), 5))'],
  // 007155d0: the eighth of what is left
  ['rest = r.ebp = i32(rest + div(e, 8));', 'rest = r.ebp = i32(rest + div(e, 7));'],
  // 007155d0: the players offered in exchange: one fewer
  ['i16(m.u32(at0(0x5c))) < i16(m.u32(at0(0x2c))));', 'i16(m.u32(at0(0x5c))) < i16(m.u32(at0(0x2c))) - 1);'],
  // 005d8670: the age after which he loses worth
  ["h('86e4'); peak = 0x1c;", "h('86e4'); peak = 0x1b;"],
  // 005d8670: an average of two standings
  ['k = div(i16(k), 2);', 'k = i16(k);'],
  // 005d8670: single precision kept as double
  ['wf32(m, at0(0x14), z);', 'wf32(m, at0(0x14), z * 1.001);'],
  // 006d9be0: the state of a deal done
  ['c.A(0x00719d40, o, 0xb);', 'c.A(0x00719d40, o, 0xc);'],
  // 006c7910: the date the move is put off to
  ['m.w16(u32(e + 2), m.u16(u32(D + 4)));', 'm.w16(u32(e + 2), m.u16(u32(D + 4)) + 1);'],
  // 006c4c70: the marks of an entry
  ['or(0x20); or(2);', 'or(0x20);'],
  // 00719c40: what comes later left out
  ["h('9cc7'); add(0x60); }", "h('9cc7'); }"],
  // 007151f0: the state of one of the players in exchange
  ['m.w8(u32(x + 8), st); return lo(x, 1);', 'return lo(x, 1);'],
  // 0058b270: a byte of the message left out
  ["w1(0x70) && w1(0x71)", "w1(0x70) && w1(0x70)"],
  // 00587200: the wrong clubs of the person
  ['0x0074d2e0, F(item2 !== 0 ? 0x48 : 0x34)', '0x0074d2e0, F(item2 !== 0 ? 0x34 : 0x48)'],
  // 00586770: another sum in the message
  ['F(0x3c, m.u32(u32(o + 0x14)));', 'F(0x3c, m.u32(u32(o + 0x10)));'],
  // 0064f3a0: the date on the message
  ['m.w16(u32(x + 0x10), m.u16(NOW));', 'm.w16(u32(x + 0x10), m.u16(NOW) + 1);'],
  // 00437850: the player's own log
  ['m.w32(u32(O + 4), own);', 'm.w32(u32(O + 4), 0);'],
  // 006d8e10: the dearer of the two prices
  ['let fee = Math.min(i32(own)', 'let fee = Math.max(i32(own)'],
  // 006dbf70: the item's bit kept
  ['f & 0xbf & ~bit);', 'f & 0xbf);'],
  // 00738930: the person not given back
  ['m.w32(out, x);\n      if (x === 0) { h(\'8adb\')', 'm.w32(out, 0);\n      if (x === 0) { h(\'8adb\')'],
  // 007155d0: a price above what he is worth kept as the sum at hand
  ['w(0x38, cap);', 'w(0x38, price);'],
  // 007155d0: a quarter instead of half of it
  ['const a = div(d(0x38), 2), l', 'const a = div(d(0x38), 4), l'],
];

test('planted faults on the recorded paths are reported; the unplanted code reports nothing', { skip: SAVES.some(cs => cs.skip) && 'no samples' }, () => {
  // one pass over the calls: each plant on the calls of the function it is
  // in, until one reports it; the source loaded again unchanged (the control)
  // on the same calls
  const file = fs.readFileSync(path.join(__dirname, '..', 'game', 'game-day-trn.js'), 'utf8');
  const fnOf = from => file.slice(0, file.indexOf(from)).match(/^  def\((0x[0-9a-f]{8})/gm).pop().slice(6);
  const left = PLANTS.map(([from, to]) => ({ to, fn: hx(fnOf(from)), mod: variant(from, to), calls: 0 }));
  const same = variant('', ''), wrong = [];
  for (const cs of [SAVES[2], SAVES[0], SAVES[1]]) {
    if (cs.skip) continue;
    const all = cs.index().cases;
    for (const n of Object.keys(all)) {
      const due = left.filter(p => !p.by && p.fn === all[n].fn);
      if (!due.length) continue;
      const r0 = runOne(cs, n, all[n], plantAll(same));
      if (r0.stopped && NEXT.has(r0.stopped)) continue;
      if (r0.diffs) wrong.push(n);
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
