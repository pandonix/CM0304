// W2-CWG: the club finance object's wage scale 00777320 (players) and
// 00776b30 (staff) (src/game/game-day-cwg.js; docs/game-day.md, W2-CWG)
// against the original:
//  - each recorded call (tools/game-oracle/w2cwg_cases.py; and those that
//    w2wag_cases.py and w2prw_cases.py recorded to splice): 0 differences
//    at the return (heap, .data, the allocator, the counters, RNG, the
//    frame, the stack from the arguments to its top, eax in full);
//  - the recorded calls of 0077d910, 0077e0d0, 00765ce0 and 0069a510, which
//    reach it, run with nothing spliced: the same;
//  - both functions from real states with every kind of nation and other
//    wages, levels, clubs and competitions (--vary), and 00765ce0 for
//    persons without a player object down to 00776b30 (--staff): eax, the
//    frame, the argument slots and every byte written outside the stack;
//  - the CONTRACT and SHORTLIST steps: no differences or errors, none
//    stops at a port of this file;
//  - faults planted on code the recorded calls run are reported.
// The default run takes a fixed sample of the calls (every one listed as
// taking a new branch edge, and every SAMPLE-th); CWG_FULL=1 takes all.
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
const CWG = require('../game/game-day-cwg.js');
const { withRegs } = require('../game/game-rules-base.js');
const regsOf = meta => (meta.regs ? { eax: meta.regs.eax, ebx: meta.regs.ebx, ebp: meta.regs.ebp, esi: meta.regs.esi, edi: meta.regs.edi } : {});

const u32 = v => v >>> 0;
const hx = a => (+a).toString(16).padStart(8, '0');
const MINE = new Set(Object.keys(CWG.PORTS).map(hx));
const line = r => `${r.call}/${r.callee} @${r.n}: ${r.status} ${r.at || ''} ${r.error || r.diffs || ''}`;
const has = s => fs.existsSync(path.join(W2S.STEPS_DIR, s, 'index.json'));

const FULL = !!process.env.CWG_FULL;

test('game-day-cwg.js: every port has a SPEC entry', () => {
  assert.deepStrictEqual(Object.keys(CWG.PORTS).filter(a => !CWG.SPEC[a]), []);
});

// ---- the recorded calls (w2cwg_cases.py, w2wag_cases.py, w2prw_cases.py, w2ctr_cases.py) ----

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
  const dir = d => path.join(ROOT, 'copy', 'game-oracle', d, save);
  const missing = ['w2cwg', 'w2wag', 'w2prw', 'w2ctr'].find(d => !fs.existsSync(path.join(dir(d), 'index.json')));
  const skip = !has(save) ? 'no ' + DIR : missing ? 'no ' + dir(missing) : false;
  let cur = null, upto = -1, files = null, kept = null;
  const idx = new Map();
  const index = (d, f = 'index.json') => {
    if (!idx.has(d + f)) idx.set(d + f, JSON.parse(fs.readFileSync(path.join(dir(d), f), 'utf8')));
    return idx.get(d + f);
  };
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
  return { save, skip, index, baseState, dir };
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
  for (const [a, f] of Object.entries(CWG.PORTS)) R.ports.set(Number(a), f);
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

// one recorded call from its pre to its post, every callee ported; one
// working copy per step. ARGS: the stack arguments; FRAMES: the lowest
// address of the frame, both from the entry esp E
const ARGS = { 0x00777320: 5, 0x00776b30: 5, 0x0077d910: 3, 0x0077e0d0: 3, 0x00765ce0: 7, 0x0069a510: 5 };
const FRAMES = { 0x00777320: E => u32((u32(E - 4) & ~7) - 0x20), 0x00776b30: E => u32(E - 0x18), 0x0077d910: E => u32((u32(E - 4) & ~7) - 0x18),
  0x0077e0d0: E => u32((u32(E - 4) & ~7) - 0x60), 0x00765ce0: E => u32(E - 0x50), 0x0069a510: E => u32(E - 0x64) };
const works = new Map();
function workOf(cs, step) {
  const key = cs.save + '/' + step;
  if (!works.has(key)) { works.clear(); works.set(key, work(cs.baseState(step))); }
  return works.get(key);
}
function runOne(cs, d, name, rec, plant) {
  const wk = workOf(cs, rec.step);
  const base = cs.baseState(rec.step);
  wk.reset();
  wk.put(read(path.join(cs.dir(d), name + '-pre.cmgs')));
  const st = Object.assign({}, wk.W, { files: new Map(base.files), finds: base.finds, vfs: base.vfs });
  const meta = st.meta;
  const { R } = runtime(st);
  const fn = parseInt(rec.fn, 16);
  const E = u32(meta.esp - 4);
  const top = u32(wk.W.regions.stack.lo + wk.W.regions.stack.buf.length);   // the whole stack above the entry
  const rel = a => (parseInt(a, 16) >= E ? 'E+' + (parseInt(a, 16) - E).toString(16) : 'E-' + (E - parseInt(a, 16)).toString(16));
  if (plant) plant(R);
  let eax;
  try { eax = withRegs(R, regsOf(meta), () => R.call(fn, meta.ecx >>> 0, ...meta.args.slice(0, ARGS[fn]))); } catch (e) {
    if (process.env.CWG_DEBUG) console.log(name, e.stack.split('\n').slice(0, 12).join('\n'));
    return { stopped: stopOf(e), diffs: 1, first: [], same: [] };
  }
  wk.reset();
  wk.put(read(path.join(cs.dir(d), name + '-pre.cmgs')));
  wk.put(read(path.join(cs.dir(d), name + '-post.cmgs')));
  const df = diffFast(wk.W, R, u32(eax) !== u32(wk.W.meta.eax));
  const sd = stackDiff(wk.W, R, FRAMES[fn](E), E).concat(stackDiff(wk.W, R, u32(E + 4), top));
  const bad = sd.length ? [`stack bytes differ at ${sd.map(rel).join(' ')}`] : [];
  return { diffs: df.n + bad.length, first: df.first, same: df.same, eax: u32(eax), want: u32(wk.W.meta.eax), bad };
}

const SAVES = ['222', '222-d226', '222-d231'].map(caseSet);
const show = (name, r) => `${name}: ${r.stopped || ''} ${r.diffs} ${JSON.stringify(r.first)} ${JSON.stringify(r.same)} eax ${hx(r.eax || 0)} want ${hx(r.want || 0)} ${(r.bad || []).join('; ')}`;

// [directory, name, record] of every recorded call of the two functions
function own(cs) {
  const out = Object.entries(cs.index('w2cwg').calls).map(([n, c]) => ['w2cwg', n, c]);
  for (const d of ['w2wag', 'w2prw']) {
    const seen = new Set();
    for (const c of Object.values(cs.index(d).calls)) {
      for (const f of c.frontier) if (!seen.has(f.name)) { seen.add(f.name); out.push([d, f.name, { step: c.step, fn: f.fn }]); }
    }
  }
  return out.sort((a, b) => a[2].step - b[2].step);
}
// and of the functions above them
const above = cs => ['w2wag', 'w2prw', 'w2ctr'].flatMap(d => Object.entries(cs.index(d).calls)
  .map(([n, c]) => [d, n, { step: c.step, fn: c.fn || '0069a510' }]).filter(([, , c]) => ARGS[parseInt(c.fn, 16)] !== undefined)).sort((a, b) => a[2].step - b[2].step);

function runAll(cs, list, sample) {
  const bad = [], n = {};
  list.forEach(([d, name, rec], i) => {
    if (!(FULL || (d === 'w2cwg' && rec.cover) || i % sample === 0)) return;
    const k = `${d} ${rec.fn}`;
    n[k] = (n[k] || 0) + 1;
    const r = runOne(cs, d, name, rec);
    if (r.diffs) bad.push(d + '/' + show(name, r));
  });
  return { bad, n };
}

for (const cs of SAVES) {
  test(`${cs.save}: each recorded call of 00777320 and 00776b30 gives 0 differences`, { skip: cs.skip }, () => {
    const all = own(cs), { bad, n } = runAll(cs, all, 4);
    console.log(cs.save, 'of', all.length, JSON.stringify(n), 'bad', bad.length);
    assert.ok(Object.keys(n).length > 0);
    assert.deepStrictEqual(bad.slice(0, 20), []);
  });

  test(`${cs.save}: the recorded calls of 0077d910, 0077e0d0, 00765ce0 and 0069a510 with nothing spliced give 0 differences`, { skip: cs.skip }, () => {
    const all = above(cs), { bad, n } = runAll(cs, all, 6);
    console.log(cs.save, 'of', all.length, JSON.stringify(n), 'bad', bad.length);
    assert.ok(Object.keys(n).length > 0);
    assert.deepStrictEqual(bad.slice(0, 20), []);
  });
}

// the labels the recorded calls reached (the others only the varied ones)
test('the branch labels reached by the recorded calls', { skip: SAVES[0].skip }, () => {
  console.log('hit', CWG.HIT.size, JSON.stringify([...CWG.HIT].sort()));
  assert.ok(CWG.HIT.size > 0);
});

// ---- real states, varied arguments (--vary, --staff) ---------------------------

function hexDiff(m, a, hex) {
  const out = [];
  const b = Buffer.from(hex, 'hex');
  for (let i = 0; i < b.length; i++) if (m.u8(u32(a + i)) !== b[i]) { out.push(hx(a + i)); if (out.length >= 4) break; }
  return out;
}

function runVaried(cs, name, b, plant, pick) {
  const wk = workOf(cs, b.step);
  const base = cs.baseState(b.step);
  wk.reset();
  wk.put(read(path.join(cs.dir('w2cwg'), name + '-pre.cmgs')));
  const st = Object.assign({}, wk.W, { files: new Map(base.files), finds: base.finds, vfs: base.vfs });
  const meta = st.meta;
  const { R } = runtime(st);
  if (plant) plant(R);
  const m = R.m;
  const E = u32(meta.esp - 4);
  // what the port writes, to compare and to undo
  let log = [];
  const w8 = m.w8, w16 = m.w16, w32 = m.w32;
  const keep = (a, n) => { for (let i = 0; i < n; i++) log.push([u32(a + i), m.u8(u32(a + i))]); };
  m.w8 = function (a, v) { keep(a, 1); return w8.call(m, a, v); };
  m.w16 = function (a, v) { keep(a, 2); return w16.call(m, a, v); };
  m.w32 = function (a, v) { keep(a, 4); return w32.call(m, a, v); };
  const bad = [], n = {};
  b.rows.forEach((row, i) => {
    if (!pick(i, row)) return;
    const fn = parseInt(row.fn, 16), S = FRAMES[fn](E), top = u32(E + 4 + 4 * ARGS[fn]);
    n[row.fn] = (n[row.fn] || 0) + 1;
    log = [];
    row.args.forEach((x, j) => m.w32(u32(E + 4 + 4 * j), x));
    for (const [a, x] of row.poke) m.w8(a, x);
    const tag = `${name}#${i} ${row.fn} ecx ${hx(row.ecx)} ${row.args.map(hx).join(' ')}`;
    let eax = null;
    try { eax = u32(withRegs(R, regsOf(meta), () => R.call(fn, row.ecx, ...row.args))); } catch (e) {
      if (process.env.CWG_DEBUG) console.log(tag, e.stack.split('\n').slice(0, 8).join('\n'));
      bad.push(`${tag}: stopped: ${stopOf(e)}`);
    }
    if (eax !== null) {
      if (eax !== u32(row.eax)) bad.push(`${tag}: eax ${eax | 0}, the original's ${row.eax | 0}`);
      const d = hexDiff(m, S, row.frame).concat(hexDiff(m, u32(E + 4), row.slots));
      if (d.length) bad.push(`${tag}: frame bytes differ at ${d.map(a => 'S+' + (parseInt(a, 16) - S).toString(16)).join(' ')}`);
      const mine = new Set(log.map(x => x[0]).filter(a => a < E - 0x10000 || a >= top));
      const theirs = new Set(row.w.map(x => x[0]));
      const off = [...mine].filter(a => !theirs.has(a)).concat(row.w.filter(([a, x]) => m.u8(a) !== x).map(x => x[0]));
      if (off.length) bad.push(`${tag}: bytes written outside the stack differ at ${off.slice(0, 4).map(hx).join(' ')}`);
    }
    for (let j = log.length - 1; j >= 0; j--) w8.call(m, log[j][0], log[j][1]);
  });
  m.w8 = w8; m.w16 = w16; m.w32 = w32;
  return { bad, n };
}

for (const cs of SAVES) {
  for (const [f, what] of [['vary.json', '00777320 and 00776b30 with every kind of nation'], ['staff.json', '00765ce0 for persons without a player object']]) {
    test(`${cs.save}: ${what}, varied arguments on real states: eax, frame and bytes written as the original's`,
      { skip: cs.skip || (!fs.existsSync(path.join(cs.dir('w2cwg'), f)) && 'no ' + f) }, () => {
        const bad = [], n = {};
        const v = cs.index('w2cwg', f);
        for (const [name, b] of Object.entries(v.bases)) {
          const r = runVaried(cs, name, b, null, (i, row) => FULL || row.cover || i % 4 === 0);
          for (const [k, c] of Object.entries(r.n)) n[k] = (n[k] || 0) + c;
          bad.push(...r.bad);
        }
        console.log(cs.save, f, JSON.stringify(n), 'bad', bad.length);
        assert.ok(Object.keys(n).length > 0);
        assert.deepStrictEqual(bad.slice(0, 20), []);
      });
  }
}

test('the branch labels reached with the varied calls', { skip: SAVES[0].skip }, () => {
  console.log('hit', CWG.HIT.size, JSON.stringify([...CWG.HIT].sort()));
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
  const file = path.join(__dirname, '..', 'game', 'game-day-cwg.js');
  const src = fs.readFileSync(file, 'utf8');
  assert.strictEqual(src.split(from).length, 2, `once in the source: ${from}`);
  const mod = { exports: {} };
  new Function('module', 'require', src.replace(from, to)).call({}, mod, p => require(path.join(path.dirname(file), p)));
  return mod.exports.PORTS;
}
const plantAll = Pt => R => { for (const [a, f] of Object.entries(Pt)) R.ports.set(Number(a), f); };

// [from, to, the call that reports it]: save/directory/name (recorded), or
// save/name#row (varied)
const PLANTS = [
  ["const share = ftol(i16(level) * f32(m, LEVEL));\n    const r = { eax: u32(share), ebx: fin, ebp: u32(E - 4)",
    "const share = ftol(i16(level) * f32(m, LEVEL)) + 1;\n    const r = { eax: u32(share), ebx: fin, ebp: u32(E - 4)", "222-d231/w2cwg/v125-00777320-37"],
  ["w(0x18, i16(level));",
    "w(0x18, u32(level));", "222-d231/w2cwg/v29-00777320-0"],
  ["Math.imul(Math.imul(d, d), 10);",
    "Math.imul(Math.imul(d, d), 9);", "222-d231/x155-0#1"],
  ["if (wage() > v) { h(id + ':cap'); setWage(v); }",
    "if (wage() < v) { h(id + ':cap'); setWage(v); }", "222-d231/x155-0#1"],
  ["r.esi = u32(n * 10);\n      if (d > n * 10) {",
    "r.esi = u32(n * 10);\n      if (d > n * 11) {", "222-d231/w2cwg/v125-00777320-109"],
  ["w(0x18, n < 1 ? 1 : n);",
    "w(0x18, n < 2 ? 2 : n);", "222-d231/x155-0#75"],
  ["q = d / i32(m.u32(u32(S + 0x18))) * K(step) * K(k);",
    "q = d / i32(m.u32(u32(S + 0x18))) * K(step);", "222-d231/w2cwg/v125-00777320-37"],
  ["q *= K(byClub[j][1]); }",
    "}", "222-d231/w2cwg/v125-00777320-142"],
  ["if (q > K(most)) { h(id + ':most'); q = K(most); }",
    "if (q > K(most)) { h(id + ':most'); }", "222-d231/w2cwg/v125-00777320-142"],
  ["w64(m, S + 0x18, x * K(byComp[1]));",
    "w64(m, S + 0x18, (x + 1) * K(byComp[1]));", "222-d231/x155-0#181"],
  ["if (v > 0x7ef4) { h('880a');",
    "if (v > 0x7ef5) { h('880a');", "222-d231/x155-0#79"],
  ["{ h('8819'); q += q; }",
    "{ h('8819'); }", "222-d231/x155-0#331"],
  ["if (q > K(LIM)) { h('8839'); q = K(LIM); }",
    "if (q > K(LIM)) { h('8839'); }", "222-d231/x155-0#1171"],
  ["setWage(wage() * q);",
    "setWage(Math.trunc(wage() * q));", "222-d231/w2cwg/v125-00777320-37"],
  ["i32(m.u32(out)) > 0x64",
    "i32(m.u32(out)) > 0x640", "222-d231/x155-0#399"],
  ["(wage() - K(0x00adb7d0)) * K(QUARTER) + K(0x00adb7d0)",
    "(wage() - K(0x00adb7d0)) * K(QUARTER)", "222-d231/x155-0#63"],
  ["if (N.half) setWage(wage() * K(N.half));",
    "", "222-d231/w2cwg/v29-00777320-25"],
  ["c32(fin, 0x74)) > 0xf4240) {",
    "c32(fin, 0x74)) >= 0xf4240) {", "222-d231/x155-0#9"],
  ["m.u32(u32(fin + 8)))) & 0xff) === 2) {",
    "m.u32(u32(fin + 8)))) & 0xff) === 1) {", "222-d231/w2cwg/v125-00777320-37"],
  ["rate(N.rate[2]);",
    "rate(N.rate[1]);", "222-d231/w2cwg/v125-00777320-39"],
  ["return end((wage() - K(t)) * q + K(base)); }",
    "return end(wage() * q + K(base)); }", "222-d231/x155-0#249"],
  ["return end(wage() * K(N.below));",
    "return end(wage());", "222-d231/x155-0#81"],
  ["const f = (last & 0xff) === 1;\n    if (N.flag) h(",
    "const f = last === 1;\n    if (N.flag) h(", "222-d231/x155-0#29"],
  ["x = x * q * K(k); ",
    "x = x * q; ", "222-d231/x155-0#33"],
  ["{ x *= q; x += x; }",
    "{ x *= q; }", "222-d231/x155-0#123"],
  ["else x *= k ? q * K(k) : q;",
    "else x *= q;", "222/w2cwg/v761-00777320-198"],
  ["[0x00bee880, P40, 0x00c17500]",
    "[0x00bee880, P40, 0x00c174f8]", "222-d231/x155-0#1103"],
  ["{ kinds: [0x31f], at: 0x0077770f, share: [P35, FIFTH, LIM, BIG, [0xa, TENTH]], rate: COMMON, over: [OV(0x00bfcd10)] }",
    "{ kinds: [0x31f], at: 0x0077770f, share: [P35, FIFTH, LIM, BIG, [0xa, TENTH]], rate: COMMON, over: [OV(0x00bfe078)] }", "222-d231/w2cwg/v125-00777320-140"],
  ["at: 0x00777cb0, share: [QUARTER, TENTH, LIM], rate: [FIFTH,",
    "at: 0x00777cb0, share: [QUARTER, TENTH, LIM], rate: [QUARTER,", "222-d231/x155-0#25"],
  ["over: [OV(0x00adb7e8)], flag: G1 }",
    "over: [OV(0x00adb7e8)], flag: G0 }", "222-d231/x155-0#109"],
  ["[0x00c17490, HALF, 0x00c17488]",
    "[0x00c17490, HALF, 0x00c17480]", "222-d231/x155-0#35"],
  ["share: [P35, TENTH, THREEQ], rate: [QUARTER, P35, 0x00ae5260]",
    "share: [P35, TENTH, LIM], rate: [QUARTER, P35, 0x00ae5260]", "222-d231/x155-0#41"],
  ["rate: [HALF, THREEQ, 0x00bee840]",
    "rate: [QUARTER, THREEQ, 0x00bee840]", "222-d231/x155-0#45"],
  ["kinds: [0x2fc, 0x312], at: 0x00778d49, share: [HALF,",
    "kinds: [0x2fc, 0x312], at: 0x00778d49, share: [P35,", "222/w2cwg/v903-00777320-137"],
  ["[0x00c174b0, P40, 0x00c174a8]",
    "[0x00c174b0, P33, 0x00c174a8]", "222-d231/x155-0#71"],
  ["[0x00bf46b8, 0x00beda10, 0x00bf46b8]",
    "[0x00bf46b8, P40, 0x00bf46b8]", "222-d231/x155-0#1665"],
  ["w(0x10, i16(level));",
    "w(0x10, level);", "222-d231/x155-0#0"],
  ["w32f(m, E + 4, w0);",
    "", "222-d231/x155-0#0"],
  ["if (nat === 0) { h('7308:nation'); return u32(share); }",
    "if (nat === 0) { h('7308:nation'); return out; }", "222-d231/x155-0#60"],
  ["w64(m, E - 8, x * K(TENTH));",
    "w64(m, E - 8, x * K(FIFTH));", "222-d231/x155-0#16"],
  ["} else if (N.half) v *= K(N.half);",
    "}", "222-d231/x155-0#14"],
  ["return end((v - K(t)) * K(k) + K(base));",
    "return end((v - K(t)) * K(k) + K(t));", "222-d231/x155-0#12"],
  ["over: [[0x00beda60, TENTH, 0x00beda28], SQ(0x00adb6f0)]",
    "over: [[0x00beda60, TENTH, 0x00beda28], SQ(0x00adb5e8)]", "222-d231/x155-0#0"],
  ["0x313, 0x2fc, 0x312, 0x300, 0x314, 0x2f9], at: 0x00777175",
    "0x313, 0x2fc, 0x312, 0x300, 0x314], at: 0x00777175", "222-d231/x155-0#74"],
  ["[0x00bee830, HALF, 0x00bee830]]",
    "[0x00bee830, QUARTER, 0x00bee830]]", "222-d231/x155-0#10"],
];

test('planted faults are reported; the unplanted code reports nothing', { skip: SAVES.some(cs => cs.skip) && 'no samples' }, () => {
  const missed = [], noisy = [];
  const step = x => Number(/\/[a-z](\d+)-/.exec(x)[1]);
  const order = PLANTS.slice().sort((a, b) => (a[2].split('/')[0] < b[2].split('/')[0] ? -1 : a[2].split('/')[0] > b[2].split('/')[0] ? 1 : step(a[2]) - step(b[2])));
  for (const [from, to, by] of order) {
    const parts = by.split('/');
    const cs = SAVES.find(x => x.save === parts[0]);
    let diffs;
    if (parts.length === 3) {
      const rec = own(cs).find(x => x[0] === parts[1] && x[1] === parts[2])[2];
      diffs = plant => runOne(cs, parts[1], parts[2], rec, plant).diffs;
    } else {
      const [name, row] = parts[1].split('#');
      diffs = plant => runVaried(cs, name, cs.index('w2cwg', 'vary.json').bases[name], plant, i => i === Number(row)).bad.length;
    }
    if (!(diffs(plantAll(variant(from, to))) > 0)) missed.push(to);
    if (diffs()) noisy.push(by);
  }
  console.log('plants', PLANTS.length, 'not reported', JSON.stringify(missed));
  assert.deepStrictEqual(missed, []);
  assert.deepStrictEqual(noisy, []);
});
