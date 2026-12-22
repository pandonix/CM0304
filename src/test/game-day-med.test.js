// W2-MED: 00628080, 005e73e0, 0062bd30 and the functions under them
// (src/game/game-day-med.js; docs/game-day.md, W2-MED) against the
// original:
//  - each original call recorded by tools/game-oracle/w2med_cases.py (under
//    the MEDIA_MANAGER and FINANCE_MANAGER steps of 222, 222-d226,
//    222-d231) runs as ported, the calls of functions nobody ported taken
//    from the record: 0 differences at each entry of those (heap, .data,
//    the allocator, the counters, the stack from the pushed arguments up to
//    the call's own arguments) and at the return (the same, the whole
//    frame, and eax in full);
//  - the steps of those handlers: no differences or errors, none stops at a
//    port of this file, those of the baseline give 0 differences;
//  - faults planted on the paths the recorded calls take are reported.
// The default run takes a fixed sample of the calls (every branch edge
// they reach, and every SAMPLE-th); MED_FULL=1 takes all of them.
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
const MED = require('../game/game-day-med.js');
const { withRegs } = require('../game/game-rules-base.js');
const regsOf = meta => (meta.regs ? { eax: meta.regs.eax, ebx: meta.regs.ebx, ebp: meta.regs.ebp, esi: meta.regs.esi, edi: meta.regs.edi } : {});

const u32 = v => v >>> 0;
const hx = a => (+a).toString(16).padStart(8, '0');
const MINE = new Set(Object.keys(MED.PORTS).map(hx));
const line = r => `${r.call}/${r.callee} @${r.n}: ${r.status} ${r.at || ''} ${r.error || r.diffs || ''}`;
const has = s => fs.existsSync(path.join(W2S.STEPS_DIR, s, 'index.json'));

const FULL = !!process.env.MED_FULL;
const SAMPLE = 8;

test('game-day-med.js: every port has a SPEC entry', () => {
  assert.deepStrictEqual(Object.keys(MED.PORTS).filter(a => !MED.SPEC[a]), []);
});

// ---- the recorded calls (w2med_cases.py) ------------------------------------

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
  const CDIR = path.join(ROOT, 'copy', 'game-oracle', 'w2med', save);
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
  for (const [a, f] of Object.entries(MED.PORTS)) R.ports.set(Number(a), f);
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

// the bytes of each function's frame below its entry esp (locals and saved
// registers)
const FRAME = { '00628080': 0x18, '00620a00': 0x10, '00620a80': 0x10, '007530d0': 0, '00624bd0': 4, '005e73e0': 0x3c, '005e4200': 0x10,
  '005c9ec0': 8, '0062bd30': 0x2c, '006204c0': 0x14, '00620940': 0x14, '00620af0': 0x14, '00620580': 0x14, '00620640': 0x14,
  '00620880': 0x14, '00620700': 0x14, '006207c0': 0x14, '00626e20': 4, '007616d0': 8, '00760a90': 4, '006203e0': 0x10,
  '0061fd50': 0xc, '006a1f90': 0x130, '0068f150': 0x48, '0068ecb0': 8, '004ee2f0': 8, '00621f90': 0x20, '00761e90': 8, '006a1f30': 8, '0075f4e0': 0xc,
  '0056df90': 0x14, '0056e2a0': 8, '0042f0d0': 0x20, '00628160': 0x40, '006285f0': 0x10, '0064fed0': 0x20, '006501d0': 0x10,
  '0040e1a0': 8, '00414530': 8, '0042f090': 0, '00732030': 0x10, '00732130': 8, '0079c580': 0x14, '00974520': 4,
  '0076dc70': 0, '0076d490': 0, '0076d4d0': 0, '0076d660': 0, '00754fe0': 0x14, '006955f0': 0x130, '00754f20': 0,
  '0077c320': 0xc, '007608c0': 0x10, '0076da90': 0 };
// ways out before all registers are saved
const NONE = [/:none$/, 0xc];
const SHORT = { '00620a00': NONE, '00620a80': NONE, '006204c0': NONE, '00620940': NONE, '00620af0': NONE, '00620580': NONE,
  '00620640': NONE, '00620880': NONE, '00620700': NONE, '006207c0': NONE, '0075f4e0': [/^f518$/, 8],
  '00732030': [/^2055$|^205f$/, 0xc], '00732130': [/^221f$/, 4], '0079c580': [/^c5a0$/, 0xc], '0077c320': [/^c32b$|^c337/, 8],
  '007608c0': [/^08cc$/, 8] };
// what of eax is not compared: these return in al (or nothing), what is
// above it was left by a virtual function whose port returns the byte
// alone. The callers read al, or nothing: 0042f0d0 at 0056e1d2, 0056e293;
// the ratings' accessors in 0042f0d0 (movsx of al after every call);
// 007616d0 by the fading events and 0061fd50 (not read); 0075f4e0 at
// 006a1f42 (eax is loaded again)
const EAX = { '0042f0d0': 0xff, '0076d490': 0xff, '0076d4d0': 0xff, '0076d660': 0xff, '0076dc70': 0xff, '007616d0': 0xff, '0075f4e0': 0 };
// bytes never written before a call that a spliced callee is entered from
// (what earlier calls, the C library's among them, left on the stack):
// function -> [offset from its entry esp, length]:
//  0056df90: the set of positions E-8 .. E-1, which 0071e9d0 fills;
//  006a1f90, 006955f0: the parts of the message at E-0xe4 that neither
//  00621780 nor 0056df90 writes (the last writers are the C library and
//  functions called before): the dword +0x44 (0056df90 writes its low
//  word), the high half of +0x64, +0x6d .. +0x6f, +0x74, +0x99 .. +0x9b, +0xab, +0xbc and,
//  in the two sets of marks at +0x78 and +0xc0, their +4 and +0x14;
//  and, where 00640790 is entered (before 0056df90 writes them), +0x50
//  and +0x54
const LEFT = { 0x0056df90: [[-8, 8]] };
LEFT[0x006a1f90] = LEFT[0x006955f0] = [[-0xe4 + 0x44, 4], [-0xe4 + 0x66, 2], [-0xe4 + 0x6d, 3], [-0xe4 + 0x74, 4], [-0xe4 + 0x7c, 4],
  [-0xe4 + 0x8c, 4], [-0xe4 + 0x99, 3], [-0xe4 + 0xab, 1], [-0xe4 + 0xbc, 4], [-0xe4 + 0xc4, 4], [-0xe4 + 0xd4, 4],
  [-0xe4 + 0x50, 8, '00640790']];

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
  const nargs = MED.SPEC[fn].args;
  const E = u32(meta.esp - 4), top = u32(E + 4 + 4 * nargs);
  const at = a => { const d = parseInt(a, 16) - E; return 'E' + (d < 0 ? '-' : '+') + Math.abs(d).toString(16); };
  const bad = [];
  let next = 0;
  const fr = rec.frontier;
  // the entry esp of each call under way: the slot holds the original's
  // return address, which no port writes
  const open = [], own = [];
  const left = (a, at) => own.some((f, i) => (LEFT[f] || []).some(([o, n, only]) => u32(a - open[i] - o) < n && (!only || only === at)));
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
      for (let i = sd.length - 1; i >= 0; i--) if (left(parseInt(sd[i], 16), f)) sd.splice(i, 1);
      if (sd.length) bad.push(`${x.name}: frame bytes differ at ${sd.slice(0, +process.env.MED_BYTES || 8).map(at).join(' ')}`);
      load(x.name + '-post');
      loadInto(R2, state(), R2.sp);
      // what it changed in its callers' locals
      const g1 = wk.W.regions.stack;
      above.forEach((v, i) => { const w = g1.buf[from - g1.lo + i]; if (w !== v || left(u32(from + i), f)) R2.m.w8(u32(from + i), w); });
      return wk.W.meta.eax >>> 0;
    });
  }
  if (plant) plant(R);
  const HIT = plant ? plant.HIT : MED.HIT;
  if (plant) HIT.clear();
  for (const l of MED.HIT) HITS.add(l);
  MED.HIT.clear();
  let eax;
  try { eax = withRegs(R, regsOf(meta), () => R.call(fn, meta.ecx >>> 0, ...meta.args.slice(0, nargs))); } catch (e) {
    if (process.env.MED_DEBUG) console.log(name, e.stack.split('\n').slice(0, 12).join('\n'));
    return { stopped: stopOf(e), diffs: 1, first: [], same: [], bad };
  }
  if (next !== fr.length) bad.push(`${name}: ${next} spliced calls, the original makes ${fr.length}`);
  load(name + '-post');
  const d = diffFast(wk.W, R, (((eax >>> 0) ^ (wk.W.meta.eax >>> 0)) & (EAX[rec.fn] === undefined ? -1 : EAX[rec.fn])) !== 0);
  const short = SHORT[rec.fn];
  const depth = short && [...HIT].some(l => short[0].test(l)) ? short[1] : FRAME[rec.fn];
  const sd = stackDiff(wk.W, R, u32(E - depth), E).concat(stackDiff(wk.W, R, u32(E + 4), top));
  if (sd.length) bad.push(`${name}: frame bytes differ at ${sd.slice(0, +process.env.MED_BYTES || 8).map(at).join(' ')}`);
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
    assert.deepStrictEqual(bad.slice(0, 20), []);
  });
}

// the branch labels the recorded calls reached (the others are listed in
// the docs section as untested)
test('the branch labels reached by the recorded calls', { skip: SAVES[0].skip }, () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'game', 'game-day-med.js'), 'utf8');
  const all = [...new Set([...src.matchAll(/h\('([^']+)'\)/g)].map(x => x[1]))];
  for (const l of MED.HIT) HITS.add(l);
  console.log('hit', JSON.stringify([...HITS].sort()));
  console.log('not hit (fixed labels)', JSON.stringify(all.filter(k => !HITS.has(k))));
  assert.ok(HITS.size > 0);
});

const STEPS = new Set(['0062c690', '0062bd30', '00628080', '005e73e0']);

// ---- the steps ---------------------------------------------------------------

for (const save of ['222', '222-d226', '222-d231']) {
  test(`${save}: the MEDIA_MANAGER's and the finance steps: no differences or errors, none stops at a port of this file`,
    { skip: !has(save) && 'no ' + save }, () => {
      const rows = W2S.runSave(save, { only: STEPS }).rows;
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
  const file = path.join(__dirname, '..', 'game', 'game-day-med.js');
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
  // 00624bd0, 00626e20: a 72nd part
  ['+ 8)), 73));', '+ 8)), 72));'],
  // 00624bd0, 00626e20: the end not limited to the length
  ['eax <= i32(n) ? eax : n', 'eax'],
  // 005e73e0: a third of a loan at most
  ['const half = div(m.i32(u32(o + 4)), 2);', 'const half = div(m.i32(u32(o + 4)), 40);'],
  // 005e73e0: the ground's size not used
  ['if (v > 20000) {', 'if (v > 2000000) {'],
  // 005e73e0: 1 for 2 above the first limit
  ['net > 0x017d7840 ||', 'net > 0x7d7840 ||'],
  // 005e73e0: 2 for 1
  ["h('78e6'); return out(1);", "h('78e6'); return out(2);"],
  // 0062bd30: a person fewer
  ['} while (i < m.i32(u32(s + 0xc)));', '} while (i < m.i32(u32(s + 0xc)) - 1);'],
  // 0062bd30: one random number too few
  ['c.A(0x00982790, RNG, 0xc350) === 0', 'i === -5'],
  // 0062bd30: the last event only
  ['m.w8(IX, m.u8(IX) - 1);', 'm.w8(IX, 0xff);'],
  // the events 0x55 .. 0x57
  ['k => k === 0x55, 1', 'k => k === 0x54, 1'],
  ['k => k === 0x56, 1', 'k => k === 0x56, 2'],
  ['k => k === 0x57, 1', 'k => k === 0x59, 1'],
  // 007616d0: the event after the one that ran out
  ['return c.X(x, 0x10, i, 1, 1);', 'return c.X(x, 0x10, i + 1, 1, 1);'],
  // 006203e0: two days less
  ['if (n !== 0) m.w8(u32(e + 2), n - 1);\n        if (n > 1)', 'if (n !== 0) m.w8(u32(e + 2), n - 2);\n        if (n > 1)'],
  // 006203e0: the index not moved down
  ['m.w8(at0, v - 1); }', '}'],
  // 0061fd50: the event left on the list
  ['drop(c, who, ix);\n    r.edi = con;', 'r.edi = con;'],
  ['c.A(0x006a1f90, reg, who, con, 0, 0)', 'c.A(0x006a1f90, reg, who, con, 0, 1)'],
  // 0068f150: the team with the least
  ['else if (v > m.i32(u32(S + 0x10))) {', 'else if (v < m.i32(u32(S + 0x10)) || m.i32(u32(S + 0x10)) === 0) {'],
  // 006a1f90: the level of a manager with a name
  ['>= 0x1f40', '>= 0x2f40'],
  ['>= 0x17 ? n : n + 0x20', '>= 0x17 ? n + 0x20 : n'],
  ["k >= 1 && k <= 3 ? 0x11", "k >= 1 && k <= 3 ? 0x40"],
  // 006a1f90: the event 0x24 for a day less
  ['0x24, lo(d, d + 1), 0)', '0x24, d, 0)'],
  ['0x29, 2, at0(0x11))', '0x29, 1, at0(0x11))'],
  // 00761e90: its second dword left out
  ['return c.X(x, 4, m.u32(e), m.u32(u32(e + 4)));', 'return c.X(x, 4, m.u32(e), 0);'],
  // 006a1f30: the word 0x12
  ['-1, 0x12, -1)', '-1, 0x13, -1)'],
  // 0056df90: the ground of the club he leaves left out
  ['put(0x54, v);', ''],
  // 0056df90: known from a lower rating on
  ['0x168)) > 0xe;', '0x168)) > -1;'],
  // 0042f0d0: the mark of an older player
  ['| 0x400000);', '| 0x800000);'],
  // 0056e2a0: the marks said of him not written
  ['c.A(0x0042f090, u32(t + 0x78), st);', ''],
  // 00754fe0: the nation's size not used
  ['w32f(m, F, q0 * f32(m, 0x00bfddf8));', ''],
  // 006501d0: the managers of every competition
  ["if (c.X(club(), 0x34) !== comp) { h('0277'); continue; }", 'c.X(club(), 0x34);'],
  // 006955f0: the limit of what there is between him and his team
  ['m.w8(b(0x10), 0x3f);', 'm.w8(b(0x10), 0x3e);'],
  // 006955f0: his team's managers told twice, not the club's
  ['r.ebx = news;\n      c.A(0x0064fd50, news, MSG, con, 0);', 'r.ebx = news;\n      c.A(0x0064fd50, news, MSG, own, 0);'],
];

test('planted faults on the recorded paths are reported; the unplanted code reports nothing', { skip: SAVES.some(cs => cs.skip) && 'no samples' }, () => {
  // the smallest sample first; a plant counts as reported at its first difference
  const order = [SAVES[2], SAVES[0], SAVES[1]];
  const reported = mod => order.some(cs => {
    const all = cs.index().cases;
    return Object.keys(all).some(n => runOne(cs, n, all[n], plantAll(mod)).diffs > 0);
  });
  const missed = PLANTS.filter(([from, to]) => !reported(variant(from, to))).map(x => x[1]);
  console.log('plants not reported', JSON.stringify(missed));
  assert.deepStrictEqual(missed, []);
  // the control goes the plants' way: the source loaded again, unchanged
  assert.ok(!reported(variant('', '')), 'unplanted');
});
