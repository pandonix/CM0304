// W2-MOR: the functions under the daily morale message 00648940
// (src/game/game-day-mor.js; docs/game-day.md 43) against the original:
//  - each original call recorded by tools/game-oracle/w2mor_cases.py (under
//    the 00648940 L1 steps of 222, 222-d226, 222-d231) runs as ported, the
//    functions of other streams or not ported (FRONTIER) taken from the
//    record: 0 differences at each entry of these (heap, .data, the
//    allocator, the counters, the stack from there to its top) and at the
//    return (the same, the frame left behind, and what the callers read of
//    eax);
//  - the L1 steps of 00648940 and the L2 steps of its callees: no
//    differences or errors, none stops at a port of this file;
//  - faults planted on the paths the recorded calls take are reported.
// The default run takes a fixed sample of the calls (every one that takes
// a new branch edge once in a function, and every SAMPLE-th) and of the
// steps; MOR_FULL=1 takes all of them.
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
const MOR = require('../game/game-day-mor.js');
const { withRegs } = require('../game/game-rules-base.js');
const regsOf = meta => (meta.regs ? { eax: meta.regs.eax, edx: meta.regs.edx, ebx: meta.regs.ebx, ebp: meta.regs.ebp, esi: meta.regs.esi, edi: meta.regs.edi } : {});

const u32 = v => v >>> 0;
const hx = a => (+a).toString(16).padStart(8, '0');
const MINE = new Set(Object.keys(MOR.PORTS).map(hx));
const line = r => `${r.call}/${r.callee} @${r.n}: ${r.status} ${r.at || ''} ${r.error || r.diffs || ''}`;
const has = s => fs.existsSync(path.join(W2S.STEPS_DIR, s, 'index.json'));

const FULL = !!process.env.MOR_FULL;
const SAMPLE = 16;

test('game-day-mor.js: every port has a SPEC entry', () => {
  assert.deepStrictEqual(Object.keys(MOR.PORTS).filter(a => !MOR.SPEC[a]), []);
});

// ---- the recorded calls (w2mor_cases.py) ------------------------------------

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
  const CDIR = path.join(ROOT, 'copy', 'game-oracle', 'w2mor', save);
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
  for (const [a, f] of Object.entries(MOR.PORTS)) R.ports.set(Number(a), f);
  const g = meta.regs;
  R.regs = { edx: g.edx >>> 0, ebx: g.ebx >>> 0, esi: g.esi >>> 0, edi: g.edi >>> 0, ebp: g.ebp >>> 0, eax: g.eax >>> 0 };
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
    if (R.m.u8(a) !== g.buf[a - g.lo]) { out.push(hx(a)); if (out.length >= 4) break; }
  }
  return out;
}

// all of the stack too: the callee writes the limit, a local of its caller
function loadInto(R, st) {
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
    const lo = Math.max(s.base, g.lo), hi = Math.min(s.base + s.bytes.length, g.lo + g.len);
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

// one recorded call: from its pre to its post, the FRONTIER functions
// spliced; one working copy per step.
// The frame each leaves behind: its lowest saved register, below the entry
// esp (the callees' frames under it are compared in their own calls)
const LOW = {
  0x007630f0: 4, 0x00764ef0: 0xc, 0x0062f820: 8, 0x009dd8c0: 0x10, 0x00785800: 0x10, 0x007858a0: 0x20, 0x0076a980: 4,
  0x00633cf0: 0x38, 0x00639580: 0x1c, 0x00634aa0: 0x428, 0x006356d0: 4, 0x00635740: 4, 0x0062f880: 0x14,
  0x00634ca0: 0x24, 0x0062ccd0: 0xc, 0x0063c7f0: 0x18, 0x0063cc30: 0x14, 0x006357b0: 0x18, 0x00644440: 0x23c,
  0x0079ab20: 0x10, 0x0079b310: 0xc, 0x0079b410: 4, 0x007a72c0: 0x14, 0x007a7460: 0x14, 0x006398a0: 0x10, 0x00639af0: 0x34,
  0x0063a550: 0x2c, 0x0063aa50: 0x20, 0x0063b270: 0x20, 0x0063bd90: 0x18, 0x0063c0b0: 0x18, 0x0063ba90: 0x18,
  0x0063c3f0: 0x18, 0x0063cee0: 0x14, 0x0063d140: 0x18, 0x0063d840: 0x20, 0x0062c8a0: 0xc, 0x0063e9c0: 0x14,
  0x0063e320: 0x18, 0x0063dde0: 0x14, 0x0063e140: 0x14, 0x0063fe30: 0x3c, 0x0063e4b0: 0x18, 0x0061f5f0: 0x18,
  0x007636e0: 0x14, 0x00763820: 0x14, 0x00763960: 0x14, 0x00763aa0: 0x14, 0x00763be0: 0x14, 0x00763d20: 0x14,
  0x0063eae0: 0x28, 0x0063f190: 0x28, 0x0063f7e0: 0x28, 0x0062ce90: 0x10, 0x0062cfe0: 4, 0x0062d070: 4,
  0x00631db0: 0xf4, 0x0076adf0: 4, 0x005dd5b0: 0x9c, 0x00623330: 0x18, 0x0074ee70: 0xdc, 0x006336b0: 0xc, 0x00633730: 0xe0,
  0x00760ac0: 0x14, 0x00760be0: 0x14, 0x0075a2a0: 0x18, 0x0067e230: 0x420, 0x00685620: 0x18, 0x00678670: 8, 0x006786b0: 8,
  0x00754900: 0x14, 0x00679bd0: 0x28, 0x00754740: 0x1c, 0x00759420: 0x10, 0x007e35c0: 0x48, 0x007b5420: 8, 0x007b7140: 0x28,
  0x004fd760: 0x14, 0x0076fbd0: 0x10, 0x00770460: 0x10,
};
// the frames aligned to 8 (and ebp at E-4): their lowest saved register
const ALIGNED = { 0x00632d20: 0x38, 0x00645440: 0x5c, 0x00696970: 0x58, 0x00691f00: 0xc0 };
const lowOf = (fn, E) => (ALIGNED[fn] ? u32(((E - 4) & ~7) - ALIGNED[fn] + (fn === 0x00645440 ? 4 : 0)) : u32(E - (LOW[fn] || 0)));
// what the callers read of eax (game-day-mor.js, SPEC.ret): the byte, the
// word or all of it; null: nothing (the callers are named at each port);
// f64: st(0), which the records do not hold (its callers' results show it)
const EAX = { u8: 0xff, u16: 0xffff, u32: 0xffffffff };
const eaxBad = (fn, got, want) => { const k = EAX[MOR.SPEC[fn].ret]; return k !== undefined && u32((got ^ want) & k) !== 0; };
// W2-MED's (not committed when this was written) and those not ported
const FRONTIER = [0x00621f90, 0x00761e90, 0x007616d0, 0x0076dc70, 0x00777320, 0x0088f710];
// 0076dc70 (a thunk: sub ecx,[ecx-4]; jmp 0076dc80: mov eax,[ecx-0xa4],
// push 0x40, call [eax+0x18]) takes no stack arguments and reads no
// stack of its callers, so its entry is checked without the stack. It is
// spliced because W2-MED's port of it leaves eax's upper half 0 where the
// original's vf 0x18 leaves a heap address's (00633cf0 adds the whole eax
// at 0063440f). At that point 00633cf0 has two dead slots, E-0x28 (never
// used by it) and E-0x20 (written at 006342a5 / 006344a5 before any
// read), which hold what earlier, deeper frames left: in the original
// msvcr71's frames among them (a return address 7c38xxxx). The whole
// stack is compared when the recorded call returns.
const NOSTACK = new Set([0x0076dc70]);
const works = new Map();
function runOne(cs, name, rec, plant) {
  const key = cs.save + '/' + rec.step;
  if (!works.has(key)) { works.clear(); works.set(key, work(cs.baseState(rec.step))); }
  const wk = works.get(key);
  const base = cs.baseState(rec.step);
  const state = () => Object.assign({}, wk.W, { files: new Map(base.files), finds: base.finds, vfs: base.vfs });
  wk.reset();
  wk.put(read(path.join(cs.CDIR, name + '-pre.cmgs')));
  const st = state();
  const meta = st.meta;
  const { R } = runtime(st);
  const fn = parseInt(rec.fn, 16);
  const nargs = MOR.SPEC[fn].args;
  const E = u32(meta.esp - 4), S = lowOf(fn, E);
  // the whole stack above: the callers' locals are there
  const top = u32(wk.W.regions.stack.lo + wk.W.regions.stack.buf.length);
  const rel = a => (parseInt(a, 16) >= E ? 'E+' + (parseInt(a, 16) - E).toString(16) : 'E-' + (E - parseInt(a, 16)).toString(16));
  const bad = [];
  let next = 0;
  const fr = rec.frontier || [];
  for (const f of FRONTIER) {
    R.ports.set(f, R2 => {
      const x = fr[next++];
      if (!x || parseInt(x.fn, 16) !== f) throw new Error(`${name}: call ${next} is ${hx(f)}, the original's ${x ? x.fn : 'none'}`);
      wk.reset();
      wk.put(read(path.join(cs.CDIR, x.name + '-pre.cmgs')));
      const d = diffFast(wk.W, R2, false);
      if (d.n) bad.push(`${x.name}: ${d.n} at entry ${JSON.stringify(d.first)} ${JSON.stringify(d.same)}`);
      if (u32(R2.sp + 4) !== wk.W.meta.esp) bad.push(`${x.name}: esp ${hx(R2.sp)} want ${hx(wk.W.meta.esp - 4)}`);
      const sd = NOSTACK.has(f) ? [] : stackDiff(wk.W, R2, u32(R2.sp + 4), top);
      if (sd.length) bad.push(`${x.name}: stack bytes differ at ${sd.map(rel).join(' ')}`);
      wk.put(read(path.join(cs.CDIR, x.name + '-post.cmgs')));
      loadInto(R2, state());
      return wk.W.meta.eax >>> 0;
    });
  }
  if (plant) plant(R);
  let eax;
  try { eax = withRegs(R, regsOf(meta), () => R.call(fn, meta.ecx >>> 0, ...meta.args.slice(0, nargs))); } catch (e) {
    if (process.env.MOR_DEBUG) console.log(name, e.stack.split('\n').slice(0, 12).join('\n'));
    return { stopped: stopOf(e), diffs: 1, first: [], same: [], bad };
  }
  if (next !== fr.length) bad.push(`${name}: ${next} spliced calls, the original makes ${fr.length}`);
  wk.reset();
  wk.put(read(path.join(cs.CDIR, name + '-pre.cmgs')));
  wk.put(read(path.join(cs.CDIR, name + '-post.cmgs')));
  const d = diffFast(wk.W, R, eaxBad(fn, eax, wk.W.meta.eax));
  // the frame left behind, the argument slots, the callers' frames
  const sd = stackDiff(wk.W, R, S, E).concat(stackDiff(wk.W, R, u32(E + 4), top));
  if (sd.length) bad.push(`${name}: stack bytes differ at ${sd.map(rel).join(' ')}`);
  return { diffs: d.n + bad.length, first: d.first, same: d.same, eax: eax >>> 0, want: wk.W.meta.eax >>> 0, bad };
}

const SAVES = ['222', '222-d226', '222-d231'].map(caseSet);
// Not of this file: 00609ae0 copies a dead stack dword into its table at
// .data 00d516e0 (0060a73b) and keeps only the low byte's kind there, so
// the next three bytes are what lay at that slot. Under 00696970 the slot
// is where 007597d0 (game-matchday-b3.js) pushed edi, the club; that port
// does not save esi/edi at E-4/E-8, so the three bytes come out 0. Such a
// result (only those bytes differ) is counted and listed, not passed: it
// goes away when 007597d0 saves the two registers.
const D516 = /^\.data 0x00d516e[123]:/;
const onlyD516 = (first, n) => first.length > 0 && first.length === n && first.every(x => D516.test(x));
// a difference other than those three bytes
const real = r => r.diffs > 0 && !(!r.stopped && !r.bad.length && !r.same.length && onlyD516(r.first, r.diffs));
const show = (name, r) => `${name}: ${r.stopped || ''} ${r.diffs} ${JSON.stringify(r.first)} ${JSON.stringify(r.same)} eax ${hx(r.eax || 0)} want ${hx(r.want || 0)} ${(r.bad || []).join('; ')}`;
// the fixed sample: the calls listed in the index as covering a new
// branch edge, and every SAMPLE-th of the others
const pickOf = all => Object.keys(all).filter((n, i) => FULL || all[n].cover || i % SAMPLE === 0);

for (const cs of SAVES) {
  test(`${cs.save}: each recorded call gives 0 differences`, { skip: cs.skip }, () => {
    const cases = cs.index().cases;
    const bad = [], known = [];
    const seen = {};
    for (const name of pickOf(cases)) {
      const r = runOne(cs, name, cases[name]);
      seen[cases[name].fn] = (seen[cases[name].fn] || 0) + 1;
      if (r.diffs && !r.stopped && !r.bad.length && !r.same.length && onlyD516(r.first, r.diffs)) known.push(name);
      else if (r.diffs) bad.push(show(name, r));
    }
    console.log(cs.save, JSON.stringify(seen), 'bad', bad.length, 'only 00d516e1..e3 (007597d0)', known.length, JSON.stringify(known));
    assert.deepStrictEqual(bad.slice(0, 20), []);
  });
}

// the branch labels the recorded calls reached (the others are listed in
// the docs section as untested)
test('the branch labels reached by the recorded calls', { skip: SAVES[0].skip }, () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'game', 'game-day-mor.js'), 'utf8');
  const all = [...new Set([...src.matchAll(/h\('([^']+)'\)/g)].map(x => x[1]))];
  console.log('hit', JSON.stringify([...MOR.HIT].sort()));
  console.log('not hit (fixed labels)', JSON.stringify(all.filter(k => !MOR.HIT.has(k))));
  assert.ok(MOR.HIT.size > 0);
});

// ---- the steps ---------------------------------------------------------------

const STEPS = ['00648940', '00645440', '00644440', '00639580', '00633730', '006336b0'];
for (const save of ['222', '222-d226', '222-d231']) {
  test(`${save}: the morale steps: no differences or errors, none stops at a port of this file`,
    { skip: !has(save) && 'no ' + save }, () => {
      const only = FULL ? STEPS : save === '222-d231' ? STEPS : ['00633730', '006336b0'];
      const rows = W2S.runSave(save, { only: new Set(only) }).rows;
      const known = rows.filter(r => r.status === 'diff' && onlyD516(r.first || [], r.diffs));
      const bad = rows.filter(r => (r.status === 'diff' && !known.includes(r)) || r.status === 'error' || r.status === 'no-post' ||
        (r.status === 'stopped' && MINE.has(r.at)));
      assert.deepStrictEqual(bad.map(line), []);
      console.log(save, 'only 00d516e1..e3 (007597d0):', known.map(line).join(' | '));
      const by = {};
      for (const r of rows) if (r.status !== 'ok') by[r.at] = (by[r.at] || 0) + 1;
      console.log(save, 'ok', rows.filter(r => r.status === 'ok').length, 'of', rows.length, JSON.stringify(by));
    });
}

// ---- reverse checks ------------------------------------------------------------

function variant(from, to) {
  const file = path.join(__dirname, '..', 'game', 'game-day-mor.js');
  const src = fs.readFileSync(file, 'utf8');
  assert.ok(src.includes(from), from);
  const mod = { exports: {} };
  new Function('module', 'require', src.replace(from, to)).call({}, mod, p => require(path.join(path.dirname(file), p)));
  return mod.exports.PORTS;
}
const plantAll = Pt => R => { for (const [a, f] of Object.entries(Pt)) R.ports.set(Number(a), f); };

const PLANTS = [
  ["K.c(0x0076ae90, p, ftol(k * -10));", "K.c(0x0076ae90, p, ftol(k * -11));", "222/s48-00645440-0"],
  ["const tm = F.c(0x64, REG, null, m.u8(0x00d0d310));", "const tm = F.c(0x64, REG, null, m.u8(0x00d0d311));", "222/s48-00645440-0"],
  ["    m.w32(L(0x220), t);\n", "    m.w32(L(0x220), t + 1);\n", "222/s48-00644440-0"],
  ["    m.w32(u32(E - 4), t);\n    F.sv(8, 'ebx'); F.sv(0xc, 'esi'); F.sv(0x10, 'edi');\n    g.edi = t;\n    const n = m.i8(u32(t + 0x60)), ls = u32(t + 0x58);", "    m.w32(u32(E - 4), t + 0x100);\n    F.sv(8, 'ebx'); F.sv(0xc, 'esi'); F.sv(0x10, 'edi');\n    g.edi = t;\n    const n = m.i8(u32(t + 0x60)), ls = u32(t + 0x58);", "222/s468-00759420-0"],
  ["      if (v + now > top) { h('a9a6'); m.w8(a, top - now); }", "      if (v + now > top) { h('a9a6'); m.w8(a, top - now + 1); }", "222/s48-0076a980-3"],
  ["m.w32(u32(E - 4), t);                // push ecx: the slot of the index byte", "m.w32(u32(E - 4), t + 0x100);", "222/s48-0079ab20-0"],
  ["w4(0x5c, 0); w4(0x30, 0); w4(0x2c, -0x186a0);", "w4(0x5c, 0); w4(0x30, 0); w4(0x2c, -0x186a1);", "222/s468-00691f00-0"],
  ["if (!club(i)) break; i++; w4(0x68, i); }", "if (!club(i)) break; i++; w4(0x68, i + 1); }", "222/s468-00691f00-0"],
  ["    m.w8(a, s);\n    return sum;", "    m.w8(a, s);\n    return u32(sum & 0xffff);", "222/s48-0052c560-1"],
  ["n = u32(n + w16(0x168)); m.w32(arg, n);", "n = u32(n + w16(0x16c)); m.w32(arg, n);", "222/s48-00633cf0-1"],
  ["if (go) F.c(0x24, 0x00633cf0, t, q);", "if (go) F.c(0x28, 0x00633cf0, t, q);", "222/s48-00639580-0"],
  ["m.w32(u32(E - 4), u32(t));                                   // push ecx", "m.w32(u32(E - 4), u32(t + 4));", "222/s468-00763960-0"],
  ["      if (F.rnd(0xe8, 7) !== 0) return;", "      if (F.rnd(0xe8, 6) !== 0) return;", "222/s1354-00633730-0"],
  ["m.w32(u32(S + 8), 0xffffd8f0);", "m.w32(u32(S + 8), 0xffffd8f1);", "222/s48-00632d20-0"],
  ["const at0 = i32(i * 0x14);", "const at0 = i32(i * 0x15);", "222/s468-00691f00-0"],
  ["if (m.u8(u32(t + 0xa3)) !== 1) { h('4c2e'); w = ftol(f0(i16(w)) * f64(m, 0x00adb628)); }", "if (m.u8(u32(t + 0xa3)) !== 1) { h('4c2e'); w = ftol(f0(i16(w)) * f64(m, 0x00adb628) + 1); }", "222/s468-00754900-69"],
  ["if (v(0x98) === 0) { h('4c85'); w += 0xbb8; }", "if (v(0x98) === 0) { h('4c85'); w += 0xbb9; }", "222/s468-00754900-69"],
  ["else if (pos & 0x38) { h('9d17'); x = by(0x21, 0x1e8480, 0x15, -0x895440, 0xbebc20); }", "else if (pos & 0x38) { h('9d17'); x = by(0x21, 0x1e8480, 0x15, -0x895440, 0xbebc21); }", "222/s468-00679bd0-0"],
  ["      x = Math.imul(x, 0xa3930);\n", "      x = Math.imul(x, 0xa3931);\n", "222/s468-00696970-0"],
];

// each fault with the recorded call that reports it (found over all the
// recorded calls); that call gives 0 without the fault
test('planted faults on the recorded paths are reported; the unplanted code reports nothing', { skip: SAVES.some(cs => cs.skip) && 'no samples' }, () => {
  const missed = [], noisy = [];
  const step = x => Number(/\/[a-z](\d+)-/.exec(x)[1]);
  const order = PLANTS.slice().sort((a, b) => (a[2].split('/')[0] < b[2].split('/')[0] ? -1 : a[2].split('/')[0] > b[2].split('/')[0] ? 1 : step(a[2]) - step(b[2])));
  for (const [from, to, by] of order) {
    const [save, name] = by.split('/');
    const cs = SAVES.find(x => x.save === save);
    const rec = cs.index().cases[name];
    if (!real(runOne(cs, name, rec, plantAll(variant(from, to))))) missed.push(to);
    if (real(runOne(cs, name, rec))) noisy.push(by);
  }
  console.log('plants', PLANTS.length, 'not reported', JSON.stringify(missed));
  assert.deepStrictEqual(missed, []);
  assert.deepStrictEqual(noisy, []);
});
