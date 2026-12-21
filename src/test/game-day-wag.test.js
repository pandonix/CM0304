// W2-WAG: the wage limits 0077d910 and 0077e0d0 (a club finance object's
// vf 0x20) and the functions under them (src/game/game-day-wag.js;
// docs/game-day.md, W2-WAG) against the original:
//  - each original call recorded by tools/game-oracle/w2wag_cases.py (under
//    the CONTRACT and SHORTLIST L2 steps of 222, 222-d226, 222-d231) runs
//    as ported, 00777320 and 00776b30 (not ported) taken from the record: 0
//    differences at each entry of these (heap, .data, the allocator, the
//    counters, the stack from the function's frame to its top) and at the
//    return (the same, and eax in full);
//  - the calls of the small functions recorded there: the same;
//  - calls from real states with varied arguments and fields: the same
//    eax, frame and bytes written;
//  - the CONTRACT and SHORTLIST steps: no differences or errors, none
//    stops at a port of this file;
//  - faults planted on the paths the recorded calls take are reported.
// The default run takes a fixed sample of the calls (every one that takes
// a new branch edge, and every SAMPLE-th); WAG_FULL=1 takes all of them.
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
const WAG = require('../game/game-day-wag.js');
const { withRegs } = require('../game/game-rules-base.js');
const regsOf = meta => (meta.regs ? { eax: meta.regs.eax, ebx: meta.regs.ebx, ebp: meta.regs.ebp, esi: meta.regs.esi, edi: meta.regs.edi } : {});

const u32 = v => v >>> 0;
const hx = a => (+a).toString(16).padStart(8, '0');
const MINE = new Set(Object.keys(WAG.PORTS).map(hx));
const line = r => `${r.call}/${r.callee} @${r.n}: ${r.status} ${r.at || ''} ${r.error || r.diffs || ''}`;
const has = s => fs.existsSync(path.join(W2S.STEPS_DIR, s, 'index.json'));

const FULL = !!process.env.WAG_FULL;
const SAMPLE = 8;

test('game-day-wag.js: every port has a SPEC entry', () => {
  assert.deepStrictEqual(Object.keys(WAG.PORTS).filter(a => !WAG.SPEC[a]), []);
});

// ---- the recorded calls (w2wag_cases.py) ------------------------------------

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
  const CDIR = path.join(ROOT, 'copy', 'game-oracle', 'w2wag', save);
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
  for (const [a, f] of Object.entries(WAG.PORTS)) R.ports.set(Number(a), f);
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

// one recorded call (0077d910, 0077e0d0 or a small function): from its pre to its
// post, the FRONTIER functions spliced; one working copy per step
// the frame each leaves behind: its lowest address, from the entry esp
const FRAMES = {
  0x0077d910: E => u32(((E - 4) & ~7) - 0x18),
  0x0077e0d0: E => u32(((E - 4) & ~7) - 0x60),
  0x00764fd0: E => u32(E - 0x10),            // (_ftol's return address goes over the saved ebx)
};
// al only: every caller tests al alone (0077dd37, 0077dd42, 0077dd4d,
// 0077dd58, 0067ea8e, 0067ea99); the rest of eax is what a player's rating vf leaves,
// and those ports (game-matchday-b5.js) return the byte
const AL_ONLY = new Set([0x00411df0, 0x00411e30, 0x00411e50, 0x0052f080]);
// 0077a4c0 giving 0: al only (its callers 0077ed77 and 0069d117 use al
// alone). At 0077a52c it leaves in the rest of eax what the competition's
// vf 0x1c left there, and those ports return the byte
const alOnly = (fn, want) => AL_ONLY.has(fn) || (fn === 0x0077a4c0 && (want & 0xff) === 0);
const FRONTIER = [0x00777320, 0x00776b30];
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
  const nargs = WAG.SPEC[fn].args;
  const E = u32(meta.esp - 4), S = FRAMES[fn] ? FRAMES[fn](E) : E;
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
      const sd = stackDiff(wk.W, R2, u32(R2.sp + 4), top);
      if (sd.length) bad.push(`${x.name}: stack bytes differ at ${sd.map(rel).join(' ')}`);
      wk.put(read(path.join(cs.CDIR, x.name + '-post.cmgs')));
      loadInto(R2, state());
      return wk.W.meta.eax >>> 0;
    });
  }
  if (plant) plant(R);
  let eax;
  try { eax = withRegs(R, regsOf(meta), () => R.call(fn, meta.ecx >>> 0, ...meta.args.slice(0, nargs))); } catch (e) {
    if (process.env.WAG_DEBUG) console.log(name, e.stack.split('\n').slice(0, 12).join('\n'));
    return { stopped: stopOf(e), diffs: 1, first: [], same: [], bad };
  }
  if (next !== fr.length) bad.push(`${name}: ${next} spliced calls, the original makes ${fr.length}`);
  wk.reset();
  wk.put(read(path.join(cs.CDIR, name + '-pre.cmgs')));
  wk.put(read(path.join(cs.CDIR, name + '-post.cmgs')));
  const d = diffFast(wk.W, R, alOnly(fn, wk.W.meta.eax) ? ((eax ^ wk.W.meta.eax) & 0xff) !== 0 : (eax >>> 0) !== (wk.W.meta.eax >>> 0));
  // the frame left behind, the argument slots, the callers' frames
  const sd = stackDiff(wk.W, R, S, E).concat(stackDiff(wk.W, R, u32(E + 4), top));
  if (sd.length) bad.push(`${name}: stack bytes differ at ${sd.map(rel).join(' ')}`);
  return { diffs: d.n + bad.length, first: d.first, same: d.same, eax: eax >>> 0, want: wk.W.meta.eax >>> 0, bad };
}

const SAVES = ['222', '222-d226', '222-d231'].map(caseSet);
const show = (name, r) => `${name}: ${r.stopped || ''} ${r.diffs} ${JSON.stringify(r.first)} ${JSON.stringify(r.same)} eax ${hx(r.eax || 0)} want ${hx(r.want || 0)} ${(r.bad || []).join('; ')}`;
// the fixed sample: the calls listed in the index as covering a new
// branch edge, and every SAMPLE-th of the others
const pickOf = all => Object.keys(all).filter((n, i) => FULL || all[n].cover || i % SAMPLE === 0);

for (const cs of SAVES) {
  test(`${cs.save}: each recorded call of 0077d910 and 0077e0d0 gives 0 differences (frame, eax in full)`, { skip: cs.skip }, () => {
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

// ---- real states, varied arguments (w2wag_cases.py --vary) ----------------------

// The functions run from the entry of a real call with another finance
// object, person, kind and status and other values in some fields of the
// club, its nation, its finances and the contract, as the original did: the
// arguments of the calls of FRONTIER, eax, the frame with the argument slots
// and every byte left changed outside the stack the same. The blocks no
// real call takes (docs/game-day.md, W2-WAG) are checked here only.
const hexDiff = (m, lo, hex) => {
  const w = Buffer.from(hex, 'hex'), out = [];
  for (let i = 0; i < w.length; i++) if (m.u8(u32(lo + i)) !== w[i]) out.push(u32(lo + i));
  return out;
};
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
  const E = u32(meta.esp - 4);
  let log = [], fr = [], next = 0, tag = '';
  const bad = [];
  for (const f of FRONTIER) {
    R.ports.set(f, (R2, ecx, ...a) => {
      const x = fr[next++];
      if (!x || parseInt(x.fn, 16) !== f) throw new Error(`${tag}: call ${next} is ${hx(f)}, the original's ${x ? x.fn : 'none'}`);
      const got = [0, 1, 2, 3, 4].map(j => m.u32(u32(R2.sp + 4 + 4 * j)));
      if (JSON.stringify(got) !== JSON.stringify(x.args)) bad.push(`${tag}: ${x.fn} called with ${got.map(hx)}, the original ${x.args.map(hx)}`);
      for (const [p, v] of x.w) m.w8(p, v);
      return x.eax >>> 0;
    });
  }
  // what the port writes, to compare and to undo
  const w8 = m.w8, w16 = m.w16, w32 = m.w32;
  const keep = (a, n) => { for (let i = 0; i < n; i++) log.push([u32(a + i), m.u8(u32(a + i))]); };
  m.w8 = function (a, v) { keep(a, 1); return w8.call(m, a, v); };
  m.w16 = function (a, v) { keep(a, 2); return w16.call(m, a, v); };
  m.w32 = function (a, v) { keep(a, 4); return w32.call(m, a, v); };
  let n = 0;
  b.rows.forEach((row, i) => {
    if (!pick(i)) return;
    n++;
    log = []; fr = row.fr; next = 0;
    row.args.forEach((x, j) => m.w32(u32(E + 4 + 4 * j), x));
    for (const [a, k, v] of row.poke) (k === 1 ? m.w8 : k === 2 ? m.w16 : m.w32)(a, v);
    const fn = parseInt(row.fn, 16), S = FRAMES[fn](E);
    tag = `${name}/${i} ${row.fn} args ${row.args.map(hx)}`;
    let eax = null;
    try { eax = u32(withRegs(R, regsOf(meta), () => R.call(fn, row.ecx, ...row.args))); } catch (e) {
      if (process.env.WAG_DEBUG) console.log(tag, e.stack.split('\n').slice(0, 8).join('\n'));
      bad.push(`${tag}: stopped: ${stopOf(e)}`);
    }
    if (eax !== null) {
      if (eax !== row.eax) bad.push(`${tag}: eax ${eax | 0}, the original's ${row.eax | 0}`);
      if (next !== fr.length) bad.push(`${tag}: ${next} spliced calls, the original makes ${fr.length}`);
      const d = hexDiff(m, S, row.frame).concat(hexDiff(m, u32(E + 4), row.slots));
      if (d.length) bad.push(`${tag}: frame bytes differ at ${d.map(a => 'S+' + (a - S).toString(16)).join(' ')}`);
      const mine = new Set(log.map(x => x[0]).filter(a => a < E - 0x10000 || a >= E + 0x40));
      const theirs = new Set(row.w.map(x => x[0]));
      const off = [...mine].filter(a => !theirs.has(a)).concat(row.w.filter(([a, v]) => m.u8(a) !== v).map(x => x[0]));
      if (off.length) bad.push(`${tag}: bytes written outside the stack differ at ${off.slice(0, 6).map(hx)}`);
    }
    for (let j = log.length - 1; j >= 0; j--) w8.call(m, log[j][0], log[j][1]);
  });
  m.w8 = w8; m.w16 = w16; m.w32 = w32;
  return { bad, n };
}
const varyOf = cs => {
  const f = path.join(cs.CDIR, 'vary.json');
  return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null;
};

for (const cs of SAVES) {
  test(`${cs.save}: both functions from real states with varied arguments: eax, frame and bytes written as the original's`,
    { skip: cs.skip || (!fs.existsSync(path.join(cs.CDIR, 'vary.json')) && 'no vary.json') }, () => {
      const bad = [];
      let n = 0;
      for (const [name, b] of Object.entries(varyOf(cs).bases)) {
        const r = runVaried(cs, name, b, null, i => FULL || i % 4 === 0);
        n += r.n;
        bad.push(...r.bad);
      }
      console.log(cs.save, 'varied calls', n, 'bad', bad.length);
      assert.ok(n > 0);
      assert.deepStrictEqual(bad.slice(0, 20), []);
    });
}

// the branch labels the recorded calls reached (the others are listed in
// the docs section as untested)
test('the branch labels reached by the recorded calls', { skip: SAVES[0].skip }, () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'game', 'game-day-wag.js'), 'utf8');
  const all = [...new Set([...src.matchAll(/h\('([^']+)'\)/g)].map(x => x[1]))];
  console.log('hit', JSON.stringify([...WAG.HIT].sort()));
  console.log('not hit (fixed labels)', JSON.stringify(all.filter(k => !WAG.HIT.has(k))));
  assert.ok(WAG.HIT.size > 0);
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
  const file = path.join(__dirname, '..', 'game', 'game-day-wag.js');
  const src = fs.readFileSync(file, 'utf8');
  assert.ok(src.includes(from), from);
  const mod = { exports: {} };
  new Function('module', 'require', src.replace(from, to)).call({}, mod, p => require(path.join(path.dirname(file), p)));
  return mod.exports.PORTS;
}
const plantAll = Pt => R => { for (const [a, f] of Object.entries(Pt)) R.ports.set(Number(a), f); };

const PLANTS = [
  ["w(0xc, x = i16(level()) - 0x36b);",
    "w(0xc, x = i16(level()) - 0x36c);", "222-d231/v155-0077d910-1"],
  ["* 7 + 0x324b",
    "* 7 + 0x324c", "222-d231/v259-0077d910-26"],
  ["+ 0x23f) * 5",
    "+ 0x240) * 5", "222-d231/v155-0077d910-0"],
  ["age() < 0x17 || age() > 0x22",
    "age() < 0x16 || age() > 0x22", "222-d226/v45-0077d910-26"],
  ["X(esi, 0x10)) + 0x2ee;",
    "X(esi, 0x10)) + 0x4ee;", "222-d226/v735-0077d910-0"],
  ["[0x00adc648, 0x00bfdbc0, 0x5dc]",
    "[0x00adb5c8, 0x00bfdbc0, 0x5dc]", "222-d231/v155-0077d910-6"],
  ["m.w8(u32(S + 0x10), m.u8(u32(c + 0xa3)));",
    "", "222-d231/v155-0077d910-0"],
  ["value(0x5d02)",
    "value(0x5c82)", "222-d231/v391-0077e0d0-2"],
  ["{ h('e689'); setSt(4); }",
    "{ h('e689'); setSt(5); }", "222/v937-0077e0d0-107"],
  ["+ cx), 0x7d)",
    "+ cx), 0x7e)", "222-d231/v211-0077e0d0-0"],
  ["K(0x00c17548) - gate() * K(0x00bf66c0)",
    "K(0x00c17548) - gate() * K(0x00bede48)", "222-d231/v211-0077e0d0-0"],
  ["if (x > K(FIFTEEN)) { h('eb1c:2'); put(x - K(HALF)); }",
    "if (x > K(FIFTEEN)) { h('eb1c:2'); put(x - K(ONE)); }", "222-d226/v1499-0077e0d0-18"],
  ["put(K(0x00c17628)); }\n    else if (less(FIFTEEN)) { h('ebd4'); add(Q1); }",
    "put(K(0x00c17628)); }\n    else if (less(FIFTEEN)) { h('ebd4'); add(HALF); }", "222-d231/v211-0077e0d0-48"],
  ["3: ONE, 4: X15",
    "3: HALF, 4: X15", "222-d231/v211-0077e0d0-2"],
  ["(lt ? X15 : Q3)",
    "(lt ? X15 : ONE)", "222-d231/v391-0077e0d0-2"],
  ["Math.imul(bud, 0x68) < bal",
    "Math.imul(bud, 0x78) < bal", "222-d231/v211-0077e0d0-35"],
  ["up(cb(0xa3) === 1 ? ONE : HALF)",
    "up(HALF)", "222-d231/v391-0077e0d0-10"],
  ["Math.imul(10 - rem,",
    "Math.imul(9 - rem,", "222-d231/v211-0077e0d0-0"],
  ["K(0x00b054f0) + K(ONE)",
    "K(0x00b054f0) + K(X125)", "222-d231/v211-0077e0d0-35"],
  ["(v * K(0x00beeb90) + K(ONE))",
    "(K(ONE) - v * K(0x00beeb90))", "222-d231/v211-0077e0d0-9"],
  ["h('fa4e'); k = K(X15);",
    "h('fa4e'); k = K(ONE);", "222-d231/v211-0077e0d0-0"],
  ["esi = 0x251c -",
    "esi = 0x251d -", "222-d231/v391-0077e0d0-20"],
  ["rest(0x9c40, Q1,",
    "rest(0x9c40, HALF,", "222-d231/v211-0077e0d0-2"],
  ["if (esi > 0x2710) { h('fc08');",
    "if (esi > 0x4e20) { h('fc08');", "222-d226/v1993-0077e0d0-2"],
  ["rest(0x1388, Q1,",
    "rest(0x1388, HALF,", "222-d226/v1473-0077e0d0-24"],
  ["age() < 0x20",
    "age() < 0x10", "222-d231/v211-0077e0d0-8"],
  ["0x00c175f0 : 0x00adb5e0",
    "0x00adb5e0 : 0x00c175f0", "222-d231/v211-0077e0d0-0"],
  ["k <= 0x28 ?",
    "k <= 0x2c ?", "222-d231/s211-005e1ef0-3"],
  ["0x00adb5f8, 0x00bee8d0, 0x00ab6d28].map",
    "0x00adb5f8, 0x00bee8d0, 0x00adb628].map", "222-d226/s1499-0077a4c0-75"],
  ["m.u32(u32(x + 0x88))",
    "m.u32(u32(x + 0x84))", "222-d231/s391-00755b40-0"],
  ["m.u8(u32(q + 0x17))",
    "m.u8(u32(q + 0x18))", "222-d231/s211-00771300-0"],
];
const VARIED_PLANTS = [
  ["? 0x00c175e8\n",
    "? 0x00bee878\n", "222-d231/x155-0077d910-0/50"],
  ["need(3, 0x30, 0x40);",
    "need(2, 0x30, 0x40);", "222/x937-0077e0d0-159/32"],
  ["K(0x00ab6e90) - gate()",
    "K(0x00c17548) - gate()", "222-d231/x211-0077e0d0-0/13"],
  ["else if (k === 2) twelve(Q3);",
    "else if (k === 2) twelve(HALF);", "222-d231/x391-0077e0d0-131/0"],
  ["if (k === -2) least(Q3);",
    "if (k === -2) least(HALF);", "222-d231/x211-0077e0d0-0/3"],
  ["year(0x13c) > Math.imul(bud, 0x19)",
    "year(0x13c) > Math.imul(bud, 0x1a)", "222-d231/x211-0077e0d0-54/69"],
  ["{ h('fdd4'); esi = now; }",
    "{ h('fdd4'); }", "222-d231/x211-0077e0d0-13/32"],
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
    const rec = cs.index().calls[name] || cs.index().cases[name];
    if (!(runOne(cs, name, rec, plantAll(variant(from, to))).diffs > 0)) missed.push(to);
    if (runOne(cs, name, rec).diffs) noisy.push(by);
  }
  // those only a varied call reports: its save, base and row
  for (const [from, to, by] of VARIED_PLANTS) {
    const [save, name, i] = by.split('/');
    const cs = SAVES.find(x => x.save === save), b = varyOf(cs).bases[name];
    if (!runVaried(cs, name, b, plantAll(variant(from, to)), j => j === +i).bad.length) missed.push(to);
    if (runVaried(cs, name, b, null, j => j === +i).bad.length) noisy.push(by);
  }
  console.log('plants', PLANTS.length + VARIED_PLANTS.length, 'not reported', JSON.stringify(missed));
  assert.deepStrictEqual(missed, []);
  assert.deepStrictEqual(noisy, []);
});
