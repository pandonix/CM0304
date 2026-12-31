// W2-CTR: the terms of a contract offer 0069a510 and the functions under
// it (src/game/game-day-ctr.js; docs/game-day.md, W2-CTR) against the
// original:
//  - each original call of 0069a510 recorded by
//    tools/game-oracle/w2ctr_cases.py (under the CONTRACT and SHORTLIST L2
//    steps of 222, 222-d226, 222-d231) runs as ported, 0077d910 /
//    0077e0d0, 0067e930 and 00765ce0 (not ported) taken from the record:
//    0 differences at each entry of these (heap, .data, the allocator, the
//    counters, the stack from the pushed arguments to its top: the offer
//    object is a local of 0069a510's caller) and at the return (the same,
//    0069a510's frame, and eax in full);
//  - the calls of the small functions recorded there: the same;
//  - the CONTRACT and SHORTLIST steps: no differences or errors, none
//    stops at a port of this file;
//  - faults planted on the paths the recorded calls take are reported.
// The default run takes a fixed sample of the calls (every one that takes
// a new branch edge, and every SAMPLE-th); CTR_FULL=1 takes all of them.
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
const CTR = require('../game/game-day-ctr.js');
const { withRegs } = require('../game/game-rules-base.js');
const regsOf = meta => (meta.regs ? { eax: meta.regs.eax, ebx: meta.regs.ebx, ebp: meta.regs.ebp, esi: meta.regs.esi, edi: meta.regs.edi } : {});

const u32 = v => v >>> 0;
const hx = a => (+a).toString(16).padStart(8, '0');
const MINE = new Set(Object.keys(CTR.PORTS).map(hx));
const line = r => `${r.call}/${r.callee} @${r.n}: ${r.status} ${r.at || ''} ${r.error || r.diffs || ''}`;
const has = s => fs.existsSync(path.join(W2S.STEPS_DIR, s, 'index.json'));

const FULL = !!process.env.CTR_FULL;
const SAMPLE = 8;

test('game-day-ctr.js: every port has a SPEC entry', () => {
  assert.deepStrictEqual(Object.keys(CTR.PORTS).filter(a => !CTR.SPEC[a]), []);
});

// ---- the recorded calls (w2ctr_cases.py) ------------------------------------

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
  const CDIR = path.join(ROOT, 'copy', 'game-oracle', 'w2ctr', save);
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
  for (const [a, f] of Object.entries(CTR.PORTS)) R.ports.set(Number(a), f);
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

// one recorded call (0069a510 or a small function): from its pre to its
// post, the FRONTIER functions spliced; one working copy per step
const FUNC = 0x0069a510, FRAME = 0x64;
const FRONTIER = [0x0067e930, 0x00765ce0, 0x0077d910, 0x0077e0d0];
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
  const fn = rec.fn ? parseInt(rec.fn, 16) : FUNC;
  const nargs = CTR.SPEC[fn].args;
  const E = u32(meta.esp - 4), S = u32(E - FRAME);
  // the whole stack above: the offer object is a local of a caller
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
      loadInto(R2, state(), R2.sp);
      return wk.W.meta.eax >>> 0;
    });
  }
  if (plant) plant(R);
  let eax;
  try { eax = withRegs(R, regsOf(meta), () => R.call(fn, meta.ecx >>> 0, ...meta.args.slice(0, nargs))); } catch (e) {
    if (process.env.CTR_DEBUG) console.log(name, e.stack.split('\n').slice(0, 12).join('\n'));
    return { stopped: stopOf(e), diffs: 1, first: [], same: [], bad };
  }
  if (next !== fr.length) bad.push(`${name}: ${next} spliced calls, the original makes ${fr.length}`);
  wk.reset();
  wk.put(read(path.join(cs.CDIR, name + '-pre.cmgs')));
  wk.put(read(path.join(cs.CDIR, name + '-post.cmgs')));
  const d = diffFast(wk.W, R, (eax >>> 0) !== (wk.W.meta.eax >>> 0));
  // the frame left behind (0069a510), the argument slots, the callers' frames
  const sd = (fn === FUNC ? stackDiff(wk.W, R, S, E) : []).concat(stackDiff(wk.W, R, u32(E + 4), top));
  if (sd.length) bad.push(`${name}: stack bytes differ at ${sd.map(rel).join(' ')}`);
  return { diffs: d.n + bad.length, first: d.first, same: d.same, eax: eax >>> 0, want: wk.W.meta.eax >>> 0, bad };
}

const SAVES = ['222', '222-d226', '222-d231'].map(caseSet);
const show = (name, r) => `${name}: ${r.stopped || ''} ${r.diffs} ${JSON.stringify(r.first)} ${JSON.stringify(r.same)} eax ${hx(r.eax || 0)} want ${hx(r.want || 0)} ${(r.bad || []).join('; ')}`;
// the fixed sample: the calls listed in the index as covering a new
// branch edge, and every SAMPLE-th of the others
const pickOf = all => Object.keys(all).filter((n, i) => FULL || all[n].cover || i % SAMPLE === 0);

for (const cs of SAVES) {
  test(`${cs.save}: each recorded call of 0069a510 gives 0 differences (frame, eax in full)`, { skip: cs.skip }, () => {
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
    console.log(cs.save, '0069a510 calls', names.length, 'of', Object.keys(calls).length, 'spliced', spliced, 'bad', bad.length);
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

// the branch labels the recorded calls reached (the others are listed in
// the docs section as untested)
test('the branch labels reached by the recorded calls', { skip: SAVES[0].skip }, () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'game', 'game-day-ctr.js'), 'utf8');
  const all = [...new Set([...src.matchAll(/h\('([^']+)'\)/g)].map(x => x[1]))];
  console.log('hit', JSON.stringify([...CTR.HIT].sort()));
  console.log('not hit (fixed labels)', JSON.stringify(all.filter(k => !CTR.HIT.has(k))));
  assert.ok(CTR.HIT.size > 0);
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
  const file = path.join(__dirname, '..', 'game', 'game-day-ctr.js');
  const src = fs.readFileSync(file, 'utf8');
  assert.ok(src.includes(from), from);
  const mod = { exports: {} };
  new Function('module', 'require', src.replace(from, to)).call({}, mod, p => require(path.join(path.dirname(file), p)));
  return mod.exports.PORTS;
}
const plantAll = Pt => R => { for (const [a, f] of Object.entries(Pt)) R.ports.set(Number(a), f); };

const PLANTS = [
  ["(cv(0x16c) + 0x14) << 1",
    "(cv(0x16c) + 0x15) << 1", "222-d231/v155-7"],
  ["wd(0x20, v);\n",
    "wd(0x20, v + 1);\n", "222-d231/v155-7"],
  ["2: 0x37, 3: 0x19",
    "2: 0x37, 3: 0x1a", "222-d231/v155-7"],
  ["{ h('aa72'); wd(0x24, 1); }",
    "{ h('aa72'); wd(0x24, 2); }", "222-d231/v155-6"],
  ["p(0x28), p(0x70)));",
    "p(0x28), p(0x70) ^ 1));", "222-d231/v155-7"],
  ["K(0x00bfe1b8) + lim1",
    "K(0x00bfe1b8) + lim1 + lim1", "222-d231/v155-7"],
  ["f * K(0x00bfe2b0) + K(0x00ab5ec8)",
    "f * K(0x00bfe2b0) + K(0x00ab5ee0)", "222-d226/v61-0"],
  ["more = !(g(0x44) < lim1);",
    "more = g(0x44) < lim1;", "222-d231/v211-3"],
  ["ftol(y < top ? y : top)",
    "ftol(y < top ? top : y)", "222-d231/v211-1"],
  ["(K(0x00beda48) - z) * v + d(0x28) * z",
    "(K(0x00beda48) - z) * v + d(0x28) * v", "222-d231/v211-2"],
  ["A(0x0078df70, s, 0, p(0x18));",
    "A(0x0078df70, s, 0, 0);", "222-d231/v155-7"],
  ["4: 2, 8: 3, 0x10: 4",
    "4: 2, 8: 4, 0x10: 4", "222-d231/s155-0078df70-1"],
  ["i8(m.u8(u32(s + 0x60))) <= 0) return 0;\n    const r = regs(R, { esi: u32(s + 0x58), edi: s });",
    "i8(m.u8(u32(s + 0x60))) <= 1) return 0;\n    const r = regs(R, { esi: u32(s + 0x58), edi: s });", "222-d231/s155-0078f060-1"],
  ["0x00b054f0, 40, 20,",
    "0x00b054f0, 40, 21,", "222-d231/v155-7"],
  ["div(m.u32(VALUE), 10)",
    "div(m.u32(VALUE), 11)", "222-d231/v155-7"],
  ["div(i16(o.qv(0x10)), 50)",
    "div(i16(o.qv(0x10)), 51)", "222-d231/v391-4"],
  ["return B.ftolAt(R, u32(esp), ra, x);",
    "const g = R.regs; R.regs = Object.assign({}, g, { ebp: undefined }); try { return B.ftolAt(R, u32(esp), ra, x); } finally { R.regs = g; }", "222/v903-3"],
  ["return lo(d, d > lim ? 0 : 1);",
    "return lo(d, d > lim ? 1 : 0);", "222-d231/v391-0"],
  ["if (y > x) return 4;",
    "if (y > x) return 5;", "222-d231/v155-0"],
  ["h('b1a7'); wg(0x44, g(0x44) * K(0x00adb570));",
    "h('b1a7'); wg(0x44, g(0x44) * K(0x00adc648));", "222-d231/v155-3"],
  ["h('bb17'); const x = st(0x78, a - 0x1c); z = x + x + z;",
    "h('bb17'); const x = st(0x78, a - 0x1c); z = x + z;", "222/v25-2"],
  ["v * K(0x00beebe8)",
    "v * K(0x00bfde30)", "222-d231/v339-4"],
  ["m.w32(ASK, p(0x74));",
    "m.w32(ASK, 0);", "222-d231/v155-7"],
  ["Math.imul(w, n)",
    "Math.imul(w, n + 1)", "222-d226/v1499-3"],
  ["|| i16(o.qv(8)) > 0x8c) r.esi = 0x19;",
    "|| i16(o.qv(8)) > 0x8c) r.esi = 0x1a;", "222-d226/v1993-1"],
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
  console.log('plants', PLANTS.length, 'not reported', JSON.stringify(missed));
  assert.deepStrictEqual(missed, []);
  assert.deepStrictEqual(noisy, []);
});
