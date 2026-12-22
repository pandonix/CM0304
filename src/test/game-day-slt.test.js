// W2-SLT: the second half of the shortlist rebuild 0069de10 and what it
// runs (src/game/game-day-slt.js; docs/game-day.md, section 46) against the
// original:
//  - each original call recorded by tools/game-oracle/w2slt_cases.py (under
//    the steps of 222, 222-d226, 222-d231 that stopped at 0069f919) runs as
//    ported, whole: 0 differences at the return (heap, .data, the allocator,
//    the counters, the frame down to what the way out gives back, the whole
//    stack above the call, and eax). Among them whole calls of 0069de10, and
//    calls of the functions in other files that got a branch with this one;
//  - the steps that call those functions: no differences or errors, none
//    stops at a port of this file;
//  - faults planted on the paths the recorded calls take are reported.
// The default run takes the calls that cover a branch edge and every
// SAMPLE-th of the others; SLT_FULL=1 takes all of them.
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
const SLT = require('../game/game-day-slt.js');
const SLR = require('../game/game-day-slr.js');
const { withRegs } = require('../game/game-rules-base.js');
const regsOf = meta => (meta.regs ? { eax: meta.regs.eax, ebx: meta.regs.ebx, ebp: meta.regs.ebp, esi: meta.regs.esi, edi: meta.regs.edi } : {});

// the functions of other files recorded with these -> stack arguments
const OTHER = { '00609ae0': 1, '006c0e30': 5, '007155d0': require('../game/game-day-trn.js').SPEC[0x007155d0].args,
  '007723d0': 1, '007724a0': 1, '007fc850': 3, '0064fed0': 3, '00723970': 3, '0069de10': SLR.SPEC[0x0069de10].args };

const u32 = v => v >>> 0;
const hx = a => (+a).toString(16).padStart(8, '0');
const MINE = new Set(Object.keys(SLT.PORTS).map(hx));
const line = r => `${r.call}/${r.callee} @${r.n}: ${r.status} ${r.at || ''} ${r.error || r.diffs || ''}`;
const has = s => fs.existsSync(path.join(W2S.STEPS_DIR, s, 'index.json'));

const FULL = !!process.env.SLT_FULL;
const SAMPLE = 8;

test('game-day-slt.js: every port has a SPEC entry', () => {
  assert.deepStrictEqual(Object.keys(SLT.PORTS).filter(a => !SLT.SPEC[a]), []);
});

// ---- the recorded calls (w2slt_cases.py) ------------------------------------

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
  const CDIR = path.join(ROOT, 'copy', 'game-oracle', 'w2slt', save);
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
  for (const [a, f] of Object.entries(SLT.PORTS)) R.ports.set(Number(a), f);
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
//  (0067a440 returns a double: its callers' results show it)
//  nothing is returned: no caller reads eax (its next use of eax is a load)
//  or it holds a byte in al, and the callers test al
const EAX = Object.fromEntries([
  ...['0067a440', '0067e5c0', '006798f0', '0068f320', '00690190', '00690be0', '00699760', '00699fe0', '006db2c0', '0071a030'].map(a => [a, 0]),
  ...['006785c0', '00691b20', '00691bd0', '006786f0', '0067a040', '00756710', '006c6920', '0064f8d0', '0075f300', '007f8430', '007f9f70', '008092f0',
    '0079a4f0', '0076bec0', '006c0e30', '007fc850', '0064fed0', '0069de10'].map(a => [a, 0xff]),
  ...['007723d0', '007724a0', '00723970'].map(a => [a, 0xffff])]);
// a function not ported that a call reaches (after a spliced one): compared
// up to there
const NEXT = new Set([]);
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
  const nargs = rec.fn in OTHER ? OTHER[rec.fn] : SLT.SPEC[fn].args;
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
      if (sd.length) bad.push(`${x.name}: frame bytes differ at ${sd.slice(0, +process.env.SLT_BYTES || 8).map(a => inFrame(parseInt(a, 16))).join(' ')}`);
      load(x.name + '-post');
      loadInto(R2, state(), R2.sp);
      // what it changed in its callers' locals
      const g1 = wk.W.regions.stack;
      above.forEach((v, i) => { const w = g1.buf[from - g1.lo + i]; if (w !== v || left(u32(from + i))) R2.m.w8(u32(from + i), w); });
      return wk.W.meta.eax >>> 0;
    });
  }
  const undo = plant ? plant(R) : null;
  const HIT = plant ? plant.HIT : SLT.HIT;
  if (plant) HIT.clear();
  for (const l of SLT.HIT) HITS.add(l);
  SLT.HIT.clear();
  let eax;
  try { eax = withRegs(R, regsOf(meta), () => R.call(fn, meta.ecx >>> 0, ...meta.args.slice(0, nargs))); } catch (e) {
    if (process.env.SLT_DEBUG) console.log(name, e.stack.split('\n').slice(0, 12).join('\n'));
    return { stopped: stopOf(e), diffs: 1, first: [], same: [], bad };
  } finally { if (undo) undo(); }
  if (next !== fr.length) bad.push(`${name}: ${next} spliced calls, the original makes ${fr.length}`);
  load(name + '-post');
  const d = diffFast(wk.W, R, (((eax >>> 0) ^ (wk.W.meta.eax >>> 0)) & (EAX[rec.fn] === undefined ? -1 : EAX[rec.fn])) !== 0);
  const depth = depthOf(rec.depth, E);
  // (the own frame and argument slots of a function of another file are not
  // compared: some of those ports leave out saved registers and dead slots;
  // 006c0e30's are: its score is in an argument slot)
  const other = rec.fn in OTHER && rec.fn !== '0069de10' && rec.fn !== '006c0e30';
  const sd = (other ? [] : stackDiff(wk.W, R, u32(E - depth), E)).concat(stackDiff(wk.W, R, u32(E + 4 + (other ? 4 * nargs : 0)), top));
  if (sd.length) bad.push(`${name}: frame bytes differ at ${sd.slice(0, +process.env.SLT_BYTES || 8).map(at).join(' ')}`);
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
    assert.deepStrictEqual(bad.slice(0, +process.env.SLT_SHOW || 20), []);
  });
}

// the branch labels the recorded calls reached (the others are listed in
// the docs section as untested)
test('the branch labels reached by the recorded calls', { skip: SAVES[0].skip }, () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'game', 'game-day-slt.js'), 'utf8');
  const all = [...new Set([...src.matchAll(/h\('([^']+)'\)/g)].map(x => x[1]))];
  for (const l of SLT.HIT) HITS.add(l);
  console.log('hit', JSON.stringify([...HITS].sort()));
  console.log('not hit (fixed labels)', JSON.stringify(all.filter(k => !HITS.has(k))));
  assert.ok(HITS.size > 0);
});

// ---- the steps ---------------------------------------------------------------

// the handlers of the steps that ran into this file's functions
const HANDLERS = new Set(['006a28a0', '005ddfb0']);

for (const save of ['222', '222-d226', '222-d231']) {
  test(`${save}: the steps of those handlers: no differences or errors, none stops at a port of this file`,
    { skip: !has(save) && 'no ' + save }, () => {
      const rows = W2S.runSave(save, { only: HANDLERS }).rows;
      const bad = rows.filter(r => r.status === 'diff' || r.status === 'error' || r.status === 'no-post' ||
        (r.status === 'stopped' && MINE.has(r.at)));
      assert.deepStrictEqual(bad.map(line), []);
      const by = {};
      for (const r of rows) if (r.status !== 'ok') by[r.at] = (by[r.at] || 0) + 1;
      console.log(save, 'ok', rows.filter(r => r.status === 'ok').length, JSON.stringify(by));
    });
}

// ---- reverse checks ------------------------------------------------------------

function variant(from, to) {
  const file = path.join(__dirname, '..', 'game', 'game-day-slt.js');
  const src = fs.readFileSync(file, 'utf8');
  assert.ok(src.includes(from), from);
  const mod = { exports: {} };
  new Function('module', 'require', src.replace(from, to)).call({}, mod, p => require(path.join(path.dirname(file), p)));
  return mod.exports;
}
// (its labels are its own: SHORT needs those of the code that ran)
const plantAll = mod => {
  const f = R => {
    for (const [a, g] of Object.entries(mod.PORTS)) R.ports.set(Number(a), g);
    // (0069de10 and 007fc850 go on in these two)
    const { tail, shutOut } = SLT;
    SLT.tail = mod.tail; SLT.shutOut = mod.shutOut;
    return () => { SLT.tail = tail; SLT.shutOut = shutOut; };
  };
  f.HIT = mod.HIT;
  return f;
};

const PLANTS = [
  // 0069de10, the second half: a mark given at another level
  ["{ h('10b'); give(2); }", "{ h('10b'); give(3); }"],
  ["{ h('137'); give(4); }", "{ h('137'); give(3); }"],
  // ... one too young to go
  ["h('fbd9');\n          return both(6);", "h('fbd9');\n          return both(4);"],
  // ... the scale of the person not halved
  ['x = was * LOW; y = was / x; }', 'x = was; y = was / x; }'],
  // ... the staff put to the entries in turn: always the first
  ['m.w32(u32(e + 0x1c), idOf(used));', 'm.w32(u32(e + 0x1c), idOf(0));'],
  // ... the best left over: the last but one
  ['wd(o.rest, idOf(n - 1));', 'wd(o.rest, idOf(n - 2));'],
  // ... a price added to the money left
  ['const left = i32(d(0x74) - m.u32(', 'const left = i32(d(0x74) + m.u32('],
  // 00691b20: worth less than the level
  ['return lo(lim, i32(v) >= i32(lim) ? 1 : 0);', 'return lo(lim, i32(v) < i32(lim) ? 1 : 0);'],
  // 00756c30 / 00756e50: the next list
  ['gather2(0x00756c30, 0x6c);', 'gather2(0x00756c30, 0x50);', 0x00756c30],
  // 00691bd0: the answer for a dear one
  ["h('1e5d'); return lo(r.eax, 3);", "h('1e5d'); return lo(r.eax, 4);"],
  // 007ca920: another figure
  ['c.A(0x007680c0, q, 2);\n  });', 'c.A(0x007680c0, q, 1);\n  });'],
  // 00678000: the pay for one of the kinds
  ['[200000, 100000, 50000, 30000]', '[200000, 100000, 50000, 35000]'],
  // 006786f0: two rows changed over
  ['[0x808, 7], [0x208, 6]', '[0x808, 6], [0x208, 7]'],
  // 006798f0: a yearly most
  ['[600000, 200000, 100000, 50000, 50000]', '[600000, 200000, 100000, 50000, 60000]'],
  // 0067c630: the club's good word for him
  ['Math.max(good * 20, div(Math.imul(good, out), 400))', 'Math.max(good * 20, div(Math.imul(good, out), 200))'],
  // 0067c630: the levels of the clubs
  ["h('c9b0'); wd(0x14, d(0x14) - i16(", "h('c9b0'); wd(0x14, d(0x14) + i16("],
  // 00756710: what the club's own staff are worth
  ['wd(0x24, d(0x24) + r.ebp);', 'wd(0x24, d(0x24) - r.ebp);'],
  // 00699fe0: another than the best
  ["h('a478');\n      wd(0x30, v);", "h('a478');\n      wd(0x30, v - 100000);"],
  // 00690be0: none found
  ['wd(0x10, NONE);\n      wd(0x34, DATE_VT);', 'wd(0x10, 0);\n      wd(0x34, DATE_VT);'],
  // 00697b00: his place at his club compared
  ["c.a(0x00722520, null, c.X(ct, 0x18)) !== 0 &&", "c.a(0x00722520, null, c.X(ct, 0x18)) === 0 &&"],
  // 0068f320: the money for the best
  ['m.w32(sum, Math.min(m.i32(sum), i(0x64)));', 'm.w32(sum, Math.max(m.i32(sum), i(0x64)));'],
  // 007722a0: the day of a month
  ['m.w16(u32(to + 4), m.u16(u32(x + 4)));', 'm.w16(u32(to + 4), m.u16(u32(x + 4)) + 1);', 0x007722a0],
  // 0067a040: how one kind does for another
  ["2: { 5: [1, 16, 17], 2: [3, 20, 21, 26, 28] },", "2: { 2: [1, 16, 17], 5: [3, 20, 21, 26, 28] },", 0x0067a040],
  // 00713a50: the kind 7
  ['if (c.x(x, 0x2c) === 7)', 'if (c.x(x, 0x2c) !== 7)'],
  // 007fc850: the entry's answer
  ["{ h('cb2b'); return 1; }", "{ h('cb2b'); return 0; }"],
  // 0064f8d0: the message's number not counted on
  ['m.w32(u32(t + 8), m.u32(u32(t + 8)) + 1);', 'm.w32(u32(t + 8), m.u32(u32(t + 8)));'],
];

test('planted faults on the recorded paths are reported; the unplanted code reports nothing', { skip: SAVES.some(cs => cs.skip) && 'no samples' }, () => {
  // one pass over the calls: each plant on the calls of the function it is
  // in, until one reports it; the source loaded again unchanged (the control)
  // on the same calls
  const file = fs.readFileSync(path.join(__dirname, '..', 'game', 'game-day-slt.js'), 'utf8');
  // the function a plant is in: before the first port the second half of 0069de10
  const fnOf = from => {
    const at = file.slice(0, file.indexOf(from));
    if (at.lastIndexOf('function shutOut(') > at.lastIndexOf('  def(0x')) return '0x007fc850';
    const l = at.match(/^  def\((0x[0-9a-f]{8})/gm);
    return l ? l.pop().slice(6) : '0x0069de10';
  };
  const left = PLANTS.map(([from, to, fn]) => ({ to, fn: hx(fn || fnOf(from)), mod: variant(from, to), calls: 0 }));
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
