// W2-PRW: a player's value 0067e930, the weekly wage 00765ce0 and the
// functions under them (src/game/game-day-prw.js; docs/game-day.md, W2-PRW)
// against the original:
//  - each original call recorded by tools/game-oracle/w2prw_cases.py (under
//    the CONTRACT and SHORTLIST steps of 222, 222-d226, 222-d231) runs as
//    ported, 00777320 / 00776b30 (not ported) taken from the record: 0
//    differences at each entry of these (heap, .data, the allocator, the
//    counters, the stack from the pushed arguments to its top) and at the
//    return (the same, the function's frame, and eax in full);
//  - the calls of the small functions recorded there: the same;
//  - both from real states with other persons, clubs, kinds, flags and
//    prices (--vary): eax, the frame, the argument slots and every byte
//    written outside the stack;
//  - the CONTRACT and SHORTLIST steps: no differences or errors, none
//    stops at a port of this file;
//  - faults planted on the paths the recorded calls take are reported.
// The default run takes a fixed sample of the calls (every one that takes
// a new branch edge, and every SAMPLE-th); PRW_FULL=1 takes all of them.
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
const PRW = require('../game/game-day-prw.js');
const { withRegs } = require('../game/game-rules-base.js');
const regsOf = meta => (meta.regs ? { eax: meta.regs.eax, ebx: meta.regs.ebx, ebp: meta.regs.ebp, esi: meta.regs.esi, edi: meta.regs.edi } : {});

const u32 = v => v >>> 0;
const hx = a => (+a).toString(16).padStart(8, '0');
const MINE = new Set(Object.keys(PRW.PORTS).map(hx));
const line = r => `${r.call}/${r.callee} @${r.n}: ${r.status} ${r.at || ''} ${r.error || r.diffs || ''}`;
const has = s => fs.existsSync(path.join(W2S.STEPS_DIR, s, 'index.json'));

const FULL = !!process.env.PRW_FULL;
const SAMPLE = 6;

test('game-day-prw.js: every port has a SPEC entry', () => {
  assert.deepStrictEqual(Object.keys(PRW.PORTS).filter(a => !PRW.SPEC[a]), []);
});

// ---- the recorded calls (w2prw_cases.py) ------------------------------------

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
  const CDIR = path.join(ROOT, 'copy', 'game-oracle', 'w2prw', save);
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
  for (const [a, f] of Object.entries(PRW.PORTS)) R.ports.set(Number(a), f);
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
    if (R.m.u8(a) !== g.buf[a - g.lo]) { out.push(hx(a)); if (out.length >= 4) break; }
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

// one recorded call (0067e930, 00765ce0 or a small function): from its pre
// to its post, the FRONTIER functions spliced; one working copy per step.
// FRAMES: the lowest address of the frame, from the entry esp
const FRAMES = { 0x0067e930: E => u32((u32(E - 4) & ~7) - 0x58), 0x00765ce0: E => u32(E - 0x50) };
const FRONTIER = [0x00776b30, 0x00777320];
// They return a byte (al 0 or 1): the rest of eax is what the player's
// getters (ported before as bytes) leave there. Their callers here test al
// only: 0067e9d2, 0067ea7b, 0067eaba, 0067eadf; 00766185 .. 00766277 and
// 00766aa5 .. 00766ae9; and 006924f2 (another caller, recorded too)
const AL = new Set([0x0067e030, 0x00728920]);
const NEXT_ARGS = 5;                      // what 00765ce0 pushes for either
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
  const nargs = PRW.SPEC[fn].args;
  const E = u32(meta.esp - 4);
  // the whole stack above the entry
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
      const sd = stackDiff(wk.W, R2, u32(R2.sp + 4), top);
      if (sd.length) bad.push(`${x.name}: stack bytes differ at ${sd.map(rel).join(' ')}`);
      // what the call writes above its entry esp (its first argument points
      // into 00765ce0's frame), then the rest of the state
      const g = wk.W.regions.stack, from = u32(R2.sp + 4) - g.lo;
      const was = g.buf.slice(from, top - g.lo);
      wk.put(read(path.join(cs.CDIR, x.name + '-post.cmgs')));
      was.forEach((v, i) => { if (g.buf[from + i] !== v) R2.m.w8(u32(g.lo + from + i), g.buf[from + i]); });
      loadInto(R2, state(), R2.sp);
      return wk.W.meta.eax >>> 0;
    });
  }
  if (plant) plant(R);
  let eax;
  try { eax = withRegs(R, regsOf(meta), () => R.call(fn, meta.ecx >>> 0, ...meta.args.slice(0, nargs))); } catch (e) {
    if (process.env.PRW_DEBUG) console.log(name, e.stack.split('\n').slice(0, 12).join('\n'));
    return { stopped: stopOf(e), diffs: 1, first: [], same: [], bad };
  }
  if (next !== fr.length) bad.push(`${name}: ${next} spliced calls, the original makes ${fr.length}`);
  wk.reset();
  wk.put(read(path.join(cs.CDIR, name + '-pre.cmgs')));
  wk.put(read(path.join(cs.CDIR, name + '-post.cmgs')));
  // a double comes back in st0 (its eight bytes), else eax in full
  // (al alone for AL's functions, see there)
  const mask = AL.has(fn) ? 0xff : 0xffffffff;
  let wrong = ((eax & mask) >>> 0) !== ((wk.W.meta.eax & mask) >>> 0);
  if (wk.W.meta.st0) {
    const x = Buffer.alloc(8);
    x.writeDoubleLE(eax);
    wrong = x.toString('hex') !== wk.W.meta.st0;
  }
  const d = diffFast(wk.W, R, wrong);
  // the frame left behind, the argument slots, the callers' frames
  const sd = (FRAMES[fn] ? stackDiff(wk.W, R, FRAMES[fn](E), E) : []).concat(stackDiff(wk.W, R, u32(E + 4), top));
  if (sd.length) bad.push(`${name}: stack bytes differ at ${sd.map(rel).join(' ')}`);
  return { diffs: d.n + bad.length, first: d.first, same: d.same, eax: eax >>> 0, want: wk.W.meta.eax >>> 0, bad };
}

const SAVES = ['222', '222-d226', '222-d231'].map(caseSet);
const show = (name, r) => `${name}: ${r.stopped || ''} ${r.diffs} ${JSON.stringify(r.first)} ${JSON.stringify(r.same)} eax ${hx(r.eax || 0)} want ${hx(r.want || 0)} ${(r.bad || []).join('; ')}`;
// the fixed sample: the calls listed in the index as covering a new
// branch edge, and every SAMPLE-th of the others
const pickOf = all => Object.keys(all).filter((n, i) => FULL || all[n].cover || i % SAMPLE === 0);

for (const cs of SAVES) {
  test(`${cs.save}: each recorded call of 0067e930 and 00765ce0 gives 0 differences (frame, eax in full)`, { skip: cs.skip }, () => {
    const calls = cs.index().calls;
    const names = pickOf(calls);
    assert.ok(names.length > 0);
    const bad = [];
    let spliced = 0;
    for (const name of names) {
      const r = runOne(cs, name, calls[name]);
      spliced += calls[name].frontier.length;
      if (r.diffs) bad.push(show(name, r));
    }
    console.log(cs.save, 'calls', names.length, 'of', Object.keys(calls).length, 'spliced', spliced, 'bad', bad.length);
    assert.deepStrictEqual(bad.slice(0, 20), []);
  });

  test(`${cs.save}: each recorded call of the small functions gives 0 differences`, { skip: cs.skip }, () => {
    const cases = cs.index().cases;
    const bad = [];
    const seen = {};
    for (const name of pickOf(cases)) {
      const r = runOne(cs, name, cases[name]);
      seen[cases[name].fn] = (seen[cases[name].fn] || 0) + 1;
      if (r.diffs) bad.push(show(name, r));
    }
    console.log(cs.save, JSON.stringify(seen), 'bad', bad.length);
    assert.deepStrictEqual(bad.slice(0, 20), []);
  });
}

function hexDiff(m, a, hex) {
  const out = [];
  const b = Buffer.from(hex, 'hex');
  for (let i = 0; i < b.length; i++) if (m.u8(u32(a + i)) !== b[i]) { out.push(hx(a + i)); if (out.length >= 4) break; }
  return out;
}

// ---- real states, varied arguments (w2prw_cases.py --vary) ----------------------

// The port runs from the entry of a real call with another person, club,
// kinds, flags and prices, as the original did: eax, the frame, the
// argument slots and every byte left changed outside the stack the same;
// the calls of the FRONTIER functions with the same esp, ecx and arguments,
// their writes taken from the record. The blocks no real call takes
// (docs/game-day.md, W2-PRW) are checked here only.
function runVaried(cs, name, b, plant, pick) {
  const key = cs.save + '/' + b.step;
  if (!works.has(key)) { works.clear(); works.set(key, work(cs.baseState(b.step))); }
  const wk = works.get(key);
  const base = cs.baseState(b.step);
  wk.reset();
  wk.put(read(path.join(cs.CDIR, name + '-pre.cmgs')));
  const st = Object.assign({}, wk.W, { files: new Map(base.files), finds: base.finds, vfs: base.vfs });
  const meta = st.meta;
  const { R } = runtime(st);
  if (plant) plant(R);
  const m = R.m;
  const fn = parseInt(b.fn, 16);
  const E = u32(meta.esp - 4), S = FRAMES[fn](E), top = u32(E + 4 + 4 * PRW.SPEC[fn].args);
  // what the port writes, to compare and to undo
  let log = [];
  const w8 = m.w8, w16 = m.w16, w32 = m.w32;
  const keep = (a, n) => { for (let i = 0; i < n; i++) log.push([u32(a + i), m.u8(u32(a + i))]); };
  m.w8 = function (a, v) { keep(a, 1); return w8.call(m, a, v); };
  m.w16 = function (a, v) { keep(a, 2); return w16.call(m, a, v); };
  m.w32 = function (a, v) { keep(a, 4); return w32.call(m, a, v); };
  const bad = [];
  let n = 0, next = 0, row = null, tag = '';
  for (const f of FRONTIER) {
    R.ports.set(f, (R2, ecx, ...args) => {
      const x = row.fr[next++];
      if (!x || parseInt(x.fn, 16) !== f) throw new Error(`call ${next} is ${hx(f)}, the original's ${x ? x.fn : 'none'}`);
      if (u32(R2.sp) !== x.sp || u32(ecx) !== x.ecx || args.slice(0, NEXT_ARGS).some((a, j) => u32(a) !== x.args[j])) {
        bad.push(`${tag}: ${hx(f)} entered with esp ${hx(R2.sp)} ecx ${hx(ecx)} ${args.map(hx).join(' ')}, the original's ${hx(x.sp)} ${hx(x.ecx)} ${x.args.map(hx).join(' ')}`);
      }
      for (const [a, y] of x.w) m.w8(a, y);
      return u32(x.eax);
    });
  }
  b.rows.forEach((rw, i) => {
    if (!pick(i, rw)) return;
    n++;
    log = [];
    row = rw;
    next = 0;
    row.args.forEach((x, j) => m.w32(u32(E + 4 + 4 * j), x));
    for (const [a, x] of row.poke || []) m.w8(a, x);
    tag = `${name}/${i} ecx ${hx(row.ecx)} ${row.args.map(hx).join(' ')}`;
    let eax = null;
    try { eax = u32(withRegs(R, regsOf(meta), () => R.call(fn, row.ecx, ...row.args))); } catch (e) {
      if (process.env.PRW_DEBUG) console.log(tag, e.stack.split('\n').slice(0, 8).join('\n'));
      bad.push(`${tag}: stopped: ${stopOf(e)}`);
    }
    if (eax !== null) {
      if (eax !== u32(row.eax)) bad.push(`${tag}: eax ${eax | 0}, the original's ${row.eax | 0}`);
      if (next !== row.fr.length) bad.push(`${tag}: ${next} spliced calls, the original makes ${row.fr.length}`);
      const d = hexDiff(m, S, row.frame).concat(hexDiff(m, u32(E + 4), row.slots));
      if (d.length) bad.push(`${tag}: frame bytes differ at ${d.map(a => 'S+' + (parseInt(a, 16) - S).toString(16)).join(' ')}`);
      const mine = new Set(log.map(x => x[0]).filter(a => a < E - 0x10000 || a >= top));
      const theirs = new Set(row.w.map(x => x[0]));
      if ([...mine].some(a => !theirs.has(a)) || row.w.some(([a, x]) => m.u8(a) !== x)) bad.push(`${tag}: bytes written outside the stack differ`);
    }
    for (let j = log.length - 1; j >= 0; j--) w8.call(m, log[j][0], log[j][1]);
  });
  m.w8 = w8; m.w16 = w16; m.w32 = w32;
  return { bad, n };
}
const varyKept = new Map();
const varied = cs => { if (!varyKept.has(cs)) varyKept.set(cs, varyOf(cs)); return varyKept.get(cs); };
const varyOf = cs => {
  const f = path.join(cs.CDIR, 'vary.json');
  return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null;
};

for (const cs of SAVES) {
  test(`${cs.save}: 0067e930 and 00765ce0 from real states with varied arguments: eax, frame and bytes written as the original's`,
    { skip: cs.skip || (!fs.existsSync(path.join(cs.CDIR, 'vary.json')) && 'no vary.json') }, () => {
      const bad = [], cnt = {};
      for (const [name, b] of Object.entries(varied(cs).bases)) {
        const r = runVaried(cs, name, b, null, (i, rw) => FULL || rw.cover || i % 4 === 0);
        cnt[b.fn] = (cnt[b.fn] || 0) + r.n;
        bad.push(...r.bad);
      }
      console.log(cs.save, 'varied calls', JSON.stringify(cnt), 'bad', bad.length);
      assert.ok(Object.keys(cnt).length === 2);
      assert.deepStrictEqual(bad.slice(0, 20), []);
    });
}

// the branch labels the recorded calls reached (the others are listed in
// the docs section as untested)
test('the branch labels reached by the recorded calls', { skip: SAVES[0].skip }, () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'game', 'game-day-prw.js'), 'utf8');
  // (labels with a value after the address are listed when hit)
  const all = [...new Set([...src.matchAll(/h\('([^']+)'\)/g)].map(x => x[1]))];
  console.log('hit', JSON.stringify([...PRW.HIT].sort()));
  console.log('not hit (fixed labels)', JSON.stringify(all.filter(k => !PRW.HIT.has(k))));
  assert.ok(PRW.HIT.size > 0);
});

// ---- the steps ---------------------------------------------------------------

for (const save of ['222', '222-d226', '222-d231']) {
  test(`${save}: CONTRACT and SHORTLIST steps: no differences or errors, none stops at a port of this file`,
    { skip: !has(save) && 'no ' + save }, () => {
      const rows = W2S.runSave(save, { only: new Set(['005df060', '006a3450']) }).rows;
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
  const file = path.join(__dirname, '..', 'game', 'game-day-prw.js');
  const src = fs.readFileSync(file, 'utf8');
  assert.strictEqual(src.split(from).length, 2, `once in the source: ${from}`);
  const mod = { exports: {} };
  new Function('module', 'require', src.replace(from, to)).call({}, mod, p => require(path.join(path.dirname(file), p)));
  return mod.exports.PORTS;
}
const plantAll = Pt => R => { for (const [a, f] of Object.entries(Pt)) R.ports.set(Number(a), f); };

const PLANTS = [
  ["best = own(t2) ? 0x21 : 0x1f;",
    "best = own(t2) ? 0x21 : 0x1e;", "222-d231/v3-0067e930-0"],
  ["wg(0x48, K(0x00bedad0)); best = own(team) ? 0x1c : 0x1a;",
    "wg(0x48, K(0x00bedac8)); best = own(team) ? 0x1c : 0x1a;", "222-d231/v3-0067e930-1"],
  ["x = K(0x00aff000) - x * half;",
    "x = K(0x00aff000) - x;", "222-d231/v3-0067e930-0"],
  ["one - x * x * K(0x00bfdc20)",
    "one - x * K(0x00bfdc20)", "222-d231/v3-0067e930-7"],
  ["[0xec, 0xf, 0x00beda98], [0x158",
    "[0xec, 0xe, 0x00beda98], [0x158", "222-d231/v3-0067e930-2"],
  ["[0x124, 0xf,",
    "[0x124, 0xe,", "222-d231/v3-0067e930-2"],
  ["const k = Math.min(0x1b - d(0x20), 5);",
    "const k = Math.min(0x1b - d(0x20), 6);", "222-d231/v3-0067e930-10"],
  ["if (n >= 0x1388) { h('ed94'); wd(0x18, 0x1388); }",
    "if (n >= 0x1388) { h('ed94'); wd(0x18, 0x1389); }", "222-d231/v125-0067e930-0"],
  ["i32(i16(X(p, 0xc)) + a - 0x9c4);\n        wd",
    "i32(i16(X(p, 0xc)) + a - 0x9c5);\n        wd", "222-d231/v125-0067e930-1"],
  ["wd(0x18, div(n - 0x2328, 2) + 0x2328);",
    "wd(0x18, div(n - 0x2328, 3) + 0x2328);", "222-d226/v1319-0067e930-0"],
  ["c = (c + (k < 0 ? 0 : k)) & 0xff;",
    "c = (c + k) & 0xff;", "222-d231/v3-0067e930-21"],
  ["const v = i8(m.u8(u32(0x00d1cd5c + k)));",
    "const v = i8(m.u8(u32(0x00d1cd5d + k)));", "222-d231/v3-0067e930-0"],
  ["const small = i16(A(0x00754570, club)) < 0x1482;",
    "const small = i16(A(0x00754570, club)) < 0x482;", "222-d231/x155-0067e930-0#41"],
  ["m.u16(u32(S + 0x38))), x), 0x19)",
    "m.u16(u32(S + 0x38))), x), 0x1a)", "222-d231/v3-0067e930-0"],
  ["Math.imul(Math.imul(x, x), 0x19)",
    "Math.imul(Math.imul(x, x), 0x18)", "222-d231/x155-0067e930-0#75"],
  ["f(pv(0x1ac, club), -1);",
    "f(pv(0x1ac, club), 1);", "222-d231/x155-0067e930-17#268"],
  ["wg(0x38, g(0x50) * half);\n        y = g(0x50) - k;",
    "wg(0x38, g(0x50) * half);\n        y = g(0x50) + k;", "222-d231/v29-0067e930-0"],
  ["if (g(0x48) < least) { h('f7bf'); wg(0x48, least); }",
    "if (g(0x48) < least) { h('f7bf'); }", "222-d231/v3-0067e930-27"],
  ["if (v < g(0x48) && v > 0) { h('fe09'); return u32(v); }",
    "if (v < g(0x48) && v > 0) { h('fe09'); }", "222-d231/v155-0067e930-45"],
  ["* 7 + 0xc8);",
    "* 7 + 0xc7);", "222-d231/x155-0067e930-17#209"],
  ["let z = d(0x34) * K(0x00bfdb98);",
    "let z = (d(0x34) + 1) * K(0x00bfdb98);", "222-d231/x155-0067e930-0#6"],
  ["if (!(g(0x48) < v)) { h('ff17'); return u32(ftol(v)); }",
    "if (g(0x48) < v) { h('ff17'); return u32(ftol(v)); }", "222-d231/x155-0067e930-0#14"],
  ["over('fc8e', 0x00ab6d28, 0x00bfdbd0, 0x00ab5ec8);",
    "over('fc8e', 0x00ab6d28, 0x00bfdbd0, 0x00ab6c28);", "222/x1253-0067e930-6#229"],
  ["let l = i8(div(size, 500) + 1);",
    "let l = i8(div(size, 500) + 2);", "222-d231/v125-00765ce0-0"],
  ["[1, 2, 3].includes(m.u8(u32(con + 0x25)))",
    "[1, 2].includes(m.u8(u32(con + 0x25)))", "222-d231/x155-00765ce0-5#67"],
  ["h('6307'); return T(0x469c4000);",
    "h('6307'); return T(0x469c4001);", "222-d231/v29-00765ce0-2"],
  ["h('627b');\n        return T(0x466a6000);",
    "h('627b');\n        return T(0x46ea6000);", "222-d231/v125-00765ce0-2"],
  ["(v * K(0x00c13ce0) + K(0x00beaeb0)) * bp",
    "(v * K(0x00c13ce0) + K(0x00beaeb0)) * (bp + 9)", "222-d231/v29-00765ce0-0"],
  ["q = div(s + i16(di) * 4 + i16(bx), 9);",
    "q = div(s + i16(di) * 4 + i16(bx), 8);", "222-d231/v29-00765ce0-0"],
  ["else if (i8(pv(0x28, 0)) > 0x21 || i8(pv(0x28, 0)) < 0x14)",
    "else if (i8(pv(0x28, 0)) > 0x21)", "222-d231/v29-00765ce0-1"],
  ["y = (x - K(0x00be8df8)) * K(0x00ab6c28) + K(0x00adb5e8);",
    "y = (x - K(0x00be8df8)) * K(0x00ab6c28);", "222-d231/v29-00765ce0-1"],
  ["f(0x28) * k4(0x00c13cc8)",
    "f(0x28) * k4(0x00c13cc4)", "222-d231/v29-00765ce0-1"],
  ["const e = div(q, 50);",
    "const e = div(q, 51);", "222-d231/v29-00765ce0-0"],
  ["y = (y2 * d(0x64) + e * y) * k4(0x00bfd98c);",
    "y = (y2 * d(0x64) + e * y2) * k4(0x00bfd98c);", "222-d231/v29-00765ce0-0"],
  ["wd(0x68, Math.imul(l, 0x1f4)); y = v / d(0x68);",
    "wd(0x68, Math.imul(l, 0x1f4)); y = v / 0x1f4;", "222-d231/v29-00765ce0-2"],
  ["if (l < 0xa) cap(Math.imul(l, 0x6d6));",
    "if (l < 0xa) cap(Math.imul(l, 0x6d7));", "222-d231/x155-00765ce0-0#39"],
  ["(f(0x64) - x) * K(0x00ab6eb0) + x",
    "(f(0x64) - x) * K(0x00ab6eb0)", "222-d226/v1319-00765ce0-0"],
  ["null, a, c, 6);",
    "null, a, c, 5);", "222-d231/v259-00765ce0-4"],
  ["wf(0x64, (w3() + z) * half); h('6e96');",
    "wf(0x64, z); h('6e96');", "222-d231/v125-00765ce0-0"],
  ["mean(n * s * K(age < 0x18 ? 0x00beda40 : 0x00adb640));",
    "mean(n * s * K(0x00adb640));", "222-d231/v155-00765ce0-0"],
  ["wf(0x64, d(0x54));",
    "wf(0x64, d(0x54) + 1);", "222-d231/v29-00765ce0-1"],
  ["let old = div(i8(X(pl, 0x84)), 5) + 0x1b;",
    "let old = div(i8(X(pl, 0x84)), 5) + 0x1c;", "222-d231/v259-00765ce0-2"],
  ["wf(0x60, w3() + k4(0x00c13c10));",
    "wf(0x60, w3() + w3() + k4(0x00c13c10));", "222-d231/v125-00765ce0-0"],
  ["if (!(w3() < d(0x5c))) wf(0x64, d(0x5c));",
    "if (w3() < d(0x5c)) wf(0x64, d(0x5c));", "222-d231/x155-00765ce0-0#1"],
  ["mix((f(0x60) + w3()) * k4(0x00adb630)); }\n          }\n        }\n        if (!done) {",
    "mix(f(0x60) + w3()); }\n          }\n        }\n        if (!done) {", "222-d231/v125-00765ce0-4"],
  ["for (;;) {\n      if (k & 1) x *= b;",
    "for (;;) {\n      x *= b;", "222-d231/s29-0067a820-0"],
  ["return u32(div(x, 2) + div(i16(val), 100));",
    "return u32(div(x, 2) + div(i16(val), 99));", "222-d231/v369-0067e930-2"],
  ["if ((bits & 0x40) && under(0x9c)) return no();",
    "if ((bits & 0x40) && under(0x98)) return no();", "222-d231/v29-00765ce0-2"],
  ["w += (0xb - i8(x)) * 0x32;",
    "w += (0xc - i8(x)) * 0x32;", "222/v25-00765ce0-3"],
];

// each fault with a call that reports it (a recorded one where any does,
// else a varied one, name#row); that call gives 0 without the fault
test('planted faults on the recorded paths are reported; the unplanted code reports nothing', { skip: SAVES.some(cs => cs.skip || !varied(cs)) && 'no samples' }, () => {
  const missed = [], noisy = [];
  const step = x => Number(/\/[a-z](\d+)-/.exec(x)[1]);
  const order = PLANTS.slice().sort((a, b) => (a[2].split('/')[0] < b[2].split('/')[0] ? -1 : a[2].split('/')[0] > b[2].split('/')[0] ? 1 : step(a[2]) - step(b[2])));
  for (const [from, to, by] of order) {
    // a recorded call, or a varied one: name#row
    const [save, call] = by.split('/');
    const [name, row] = call.split('#');
    const cs = SAVES.find(x => x.save === save);
    const rec = row === undefined ? cs.index().calls[name] || cs.index().cases[name] : varied(cs).bases[name];
    const diffs = plant => (row === undefined ? runOne(cs, name, rec, plant).diffs : runVaried(cs, name, rec, plant, i => i === Number(row)).bad.length);
    if (!(diffs(plantAll(variant(from, to))) > 0)) missed.push(to);
    if (diffs()) noisy.push(by);
  }
  console.log('plants', PLANTS.length, 'not reported', JSON.stringify(missed));
  assert.deepStrictEqual(missed, []);
  assert.deepStrictEqual(noisy, []);
});
