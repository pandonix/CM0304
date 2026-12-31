// W2-VAL: a person's value for a slot 006861d0 and the small functions
// under it (src/game/game-day-val.js; docs/game-day.md, W2-VAL) against
// the original:
//  - each original call recorded by tools/game-oracle/w2val_cases.py
//    (under the SHORTLIST steps of 222, 222-d226, 222-d231) runs as
//    ported, nothing spliced: 0 differences at the return (heap, .data,
//    the allocator, the counters, 006861d0's frame with its argument
//    slots, and eax in full, or st0 where a double is returned);
//  - the calls of the small functions recorded there: the same;
//  - 00727600's calls recorded by w2src_cases.py: every call of 006861d0
//    in them is made by the port, with the original's eax and written
//    bytes (VAL_FULL=1: all of them; else a sample);
//  - the SHORTLIST steps: no differences or errors, none stops at
//    006861d0 or a port of this file;
//  - faults planted on the paths the recorded calls take are reported.
// The default run takes a fixed sample of the calls (those that take a
// new branch edge, and every SAMPLE-th); VAL_FULL=1 takes all of them.
// Heavy (replays of the day's records): run it alone through heavy.sh.
// Skipped without the save-derived records (copy/, not in git).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const ROOT = path.join(__dirname, '..', '..');
const SRC = path.join(ROOT, 'src');
const W2S = require(path.join(ROOT, 'tools', 'game-oracle', 'w2s_steps.js'));
const W1S = require(path.join(ROOT, 'tools', 'game-oracle', 'w1s_steps.js'));
const T = require('./game-trace.js');
const GS = require('../game/game-state.js');
const { compare } = require('../game/game-cmp.js');
const VAL = require('../game/game-day-val.js');
const { withRegs } = require('../game/game-rules-base.js');
const regsOf = meta => (meta.regs ? { eax: meta.regs.eax, ebx: meta.regs.ebx, ebp: meta.regs.ebp, esi: meta.regs.esi, edi: meta.regs.edi } : {});

const u32 = v => v >>> 0;
const hx = a => (+a).toString(16).padStart(8, '0');
const MINE = new Set(Object.keys(VAL.PORTS).map(hx));
const line = r => `${r.call}/${r.callee} @${r.n}: ${r.status} ${r.at || ''} ${r.error || r.diffs || ''}`;
const has = s => fs.existsSync(path.join(W2S.STEPS_DIR, s, 'index.json'));

const FULL = !!process.env.VAL_FULL;
const SAMPLE = 8;

test('game-day-val.js: every port has a SPEC entry', () => {
  assert.deepStrictEqual(Object.keys(VAL.PORTS).filter(a => !VAL.SPEC[a]), []);
});

// ---- the recorded calls (w2val_cases.py) ------------------------------------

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
  const CDIR = path.join(ROOT, 'copy', 'game-oracle', 'w2val', save);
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
  for (const [a, f] of Object.entries(VAL.PORTS)) R.ports.set(Number(a), f);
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

// one recorded call (006861d0 or a small function): from its pre to its
// post; one working copy per step
const FRAME = 0x74;
// They return a byte: 00411dd0, 00411e70 (setge, al) and 00722960 (al 1 .. 4).
// The rest of eax is what 00768e00 (the ratings' vf 0x18, ported before as
// a byte) and the vf 0x68, 0x140 leave there. Every caller here reads al
// only: 00687c38, 00687c47, 00689c0c, 0068ac61 (test / neg al), 007237e0
// (movsx eax, al)
const AL = new Set([0x00411dd0, 0x00411e70, 0x00722960]);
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
  const fn = rec.fn ? parseInt(rec.fn, 16) : 0x006861d0;
  const E = u32(meta.esp - 4), S = u32(E - FRAME);
  const bad = [];
  if (plant) plant(R);
  let eax;
  try { eax = withRegs(R, regsOf(meta), () => R.call(fn, meta.ecx >>> 0, ...meta.args.slice(0, VAL.SPEC[fn].args))); } catch (e) {
    if (process.env.VAL_DEBUG) console.log(name, e.stack.split('\n').slice(0, 12).join('\n'));
    // 007c97a0 is ported for the figures and competitions 006861d0 asks for;
    // another caller's stop cleanly
    const f = meta.args[0] & 0xff, w = meta.args[1] & 0xff;
    const other = fn === 0x007c97a0 && (w === 6 || ![0x1f, 0x20, 0x32].includes(f)) && stopOf(e) === '007c97a0';
    return { stopped: stopOf(e), other, diffs: other ? 0 : 1, first: [], same: [], bad };
  }
  wk.reset();
  wk.put(read(path.join(cs.CDIR, name + '-pre.cmgs')));
  wk.put(read(path.join(cs.CDIR, name + '-post.cmgs')));
  // a double comes back in st0 (its eight bytes), else eax
  // (al alone for AL's functions, see there)
  const mask = AL.has(fn) ? 0xff : 0xffffffff;
  let wrong = ((eax & mask) >>> 0) !== ((wk.W.meta.eax & mask) >>> 0);
  if (wk.W.meta.st0) {
    const x = Buffer.alloc(8);
    x.writeDoubleLE(eax);
    wrong = x.toString('hex') !== wk.W.meta.st0;
  }
  const d = diffFast(wk.W, R, wrong);
  if (fn === 0x006861d0) {
    // the frame left behind (the saved registers in it) and the argument
    // slots; nothing left out
    const sd = stackDiff(wk.W, R, S, E).concat(stackDiff(wk.W, R, u32(E + 4), u32(E + 0x38)));
    if (sd.length) bad.push(`${name}: frame bytes differ at ${sd.map(a => 'S+' + (parseInt(a, 16) - S).toString(16)).join(' ')}`);
  }
  return { diffs: d.n + bad.length, first: d.first, same: d.same, eax: eax >>> 0, want: wk.W.meta.eax >>> 0, bad };
}

const SAVES = ['222', '222-d226', '222-d231'].map(caseSet);
const show = (name, r) => `${name}: ${r.stopped || ''} ${r.diffs} ${JSON.stringify(r.first)} ${JSON.stringify(r.same)} eax ${hx(r.eax || 0)} want ${hx(r.want || 0)} ${(r.bad || []).join('; ')}`;
// the fixed sample: the calls listed in the index as covering a new
// branch edge, and every SAMPLE-th of the others
const pickOf = all => Object.keys(all).filter((n, i) => FULL || all[n].cover || i % SAMPLE === 0);

for (const cs of SAVES) {
  test(`${cs.save}: each recorded call of 006861d0 gives 0 differences (frame, eax in full)`, { skip: cs.skip }, () => {
    const calls = cs.index().calls;
    const names = pickOf(calls);
    assert.ok(names.length > 0);
    const bad = [];
    for (const name of names) {
      const r = runOne(cs, name, calls[name]);
      if (r.diffs) bad.push(show(name, r));
    }
    console.log(cs.save, '006861d0 calls', names.length, 'of', Object.keys(calls).length, 'bad', bad.length);
    assert.deepStrictEqual(bad.slice(0, 20), []);
  });

  test(`${cs.save}: each recorded call of the small functions gives 0 differences`, { skip: cs.skip }, () => {
    const cases = cs.index().cases;
    const bad = [];
    const seen = {};
    for (const name of pickOf(cases)) {
      const r = runOne(cs, name, cases[name]);
      const k = cases[name].fn + (r.other ? ' (another figure: stops)' : '');
      seen[k] = (seen[k] || 0) + 1;
      if (r.diffs) bad.push(show(name, r));
    }
    console.log(cs.save, JSON.stringify(seen), 'bad', bad.length);
    assert.deepStrictEqual(bad.slice(0, 20), []);
  });
}

// ---- the slot search's calls (w2src_cases.py) ---------------------------------

const SRCDIR = path.join(ROOT, 'copy', 'game-oracle', 'w2src');
function hexDiff(m, a, hex) {
  const out = [];
  const b = Buffer.from(hex, 'hex');
  for (let i = 0; i < b.length; i++) if (m.u8(u32(a + i)) !== b[i]) { out.push(hx(a + i)); if (out.length >= 4) break; }
  return out;
}
function hexPut(m, a, hex) {
  const b = Buffer.from(hex, 'hex');
  for (let i = 0; i < b.length; i++) m.w8(u32(a + i), b[i]);
}

// one recorded outer call of 00727600, every call of 006861d0 in it made by
// the port: its eax, the bytes the original's call writes and the counters
// against the original's; the other recorded callees spliced
function runSearch(cs, dir, name, c) {
  const key = cs.save + '/' + c.step;
  if (!works.has(key)) { works.clear(); works.set(key, work(cs.baseState(c.step))); }
  const wk = works.get(key);
  const base = cs.baseState(c.step);
  wk.reset();
  wk.put(read(path.join(dir, name + '-pre.cmgs')));
  const st = Object.assign({}, wk.W, { files: new Map(base.files), finds: base.finds, vfs: base.vfs });
  const meta = st.meta;
  const { R } = runtime(st);
  const log = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(dir, name + '-calls.json.gz'))).toString());
  const bad = [];
  let next = 0, mine = 0;
  for (const fn of new Set(log.filter(x => x.fn).map(x => x.fn))) {
    const own = parseInt(fn, 16) === 0x006861d0 ? VAL.PORTS[0x006861d0] : null;
    R.ports.set(parseInt(fn, 16), (R2, ecx, ...args) => {
      const j = next++;
      const x = log[2 * j], y = log[2 * j + 1];
      const m = R2.m, env = R2.env, sp = u32(R2.sp);
      const tag = `${name}#${j}`;
      if (!x || x.fn !== fn) throw new Error(`${tag}: the port calls ${fn}, the original ${x && x.fn}`);
      if (own) {
        mine++;
        const eax = u32(own(R2, ecx, ...args));
        if (eax !== u32(y.eax)) bad.push(`${tag}: eax ${hx(eax)}, the original's ${hx(y.eax)}`);
        if (y.full) bad.push(`${tag}: a full record`);
        else for (const [a, hex] of y.w) { const d = hexDiff(m, a, hex); if (d.length) { bad.push(`${tag}: written bytes differ at ${d.join(' ')}`); break; } }
        if (env.tick !== y.cnt[0] || env.rand !== y.cnt[1]) bad.push(`${tag}: counters`);
        return eax;
      }
      if (y.full) {
        wk.reset();
        wk.put(read(path.join(dir, `f${name.slice(1)}-${j}-post.cmgs`)));
        loadInto(R2, wk.W, sp);
      } else {
        for (const [a, hex] of y.w) hexPut(m, a, hex);
        env.tick = y.cnt[0]; env.rand = y.cnt[1];
      }
      return u32(y.eax);
    });
  }
  try {
    const eax = withRegs(R, regsOf(meta), () => R.call(0x00727600, meta.ecx >>> 0, ...meta.args.slice(0, 18)));
    if (u32(eax) !== u32(c.eax)) bad.push(`${name}: eax ${hx(eax)}, the original's ${hx(c.eax)}`);
  } catch (e) { bad.push(`${name}: stopped: ${stopOf(e)}`); }
  if (next !== log.length / 2) bad.push(`${name}: ${next} of ${log.length / 2} calls made`);
  return { bad, mine };
}

for (const cs of SAVES) {
  const dir = path.join(SRCDIR, cs.save);
  test(`${cs.save}: every call of 006861d0 in the recorded calls of 00727600 returns the original's value`,
    { skip: cs.skip || (!fs.existsSync(path.join(dir, 'index.json')) && 'no ' + dir) }, () => {
      const calls = JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8')).calls;
      const names = Object.keys(calls).filter((n, i) => FULL || i % 12 === 0);
      const bad = [];
      let n = 0;
      for (const name of names) {
        const r = runSearch(cs, dir, name, calls[name]);
        n += r.mine;
        bad.push(...r.bad.slice(0, 4));
      }
      console.log(cs.save, '00727600 calls', names.length, 'of', Object.keys(calls).length, 'calls of 006861d0', n, 'bad', bad.length);
      assert.ok(n > 0);
      assert.deepStrictEqual(bad.slice(0, 20), []);
    });
}

// ---- real states, varied arguments (w2val_cases.py --vary) ----------------------

// The port runs from the entry of a real call with other slots, flags and
// role bits, as the original did: eax, the frame with the argument slots
// and every byte left changed outside the stack the same. The blocks no
// real call takes (docs/game-day.md, W2-VAL) are checked here only.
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
  const E = u32(meta.esp - 4), S = u32(E - FRAME);
  // what the port writes, to compare and to undo
  let log = [];
  const w8 = m.w8, w16 = m.w16, w32 = m.w32;
  const keep = (a, n) => { for (let i = 0; i < n; i++) log.push([u32(a + i), m.u8(u32(a + i))]); };
  m.w8 = function (a, v) { keep(a, 1); return w8.call(m, a, v); };
  m.w16 = function (a, v) { keep(a, 2); return w16.call(m, a, v); };
  m.w32 = function (a, v) { keep(a, 4); return w32.call(m, a, v); };
  const bad = [];
  let n = 0;
  b.rows.forEach((row, i) => {
    if (!pick(i)) return;
    n++;
    log = [];
    row.args.forEach((x, j) => m.w32(u32(E + 4 + 4 * j), x));
    for (const [a, v] of row.poke) m.w32(a, v);
    const tag = `${name}/${i} slot ${hx(row.args[0])} flags ${hx(row.args[1])}`;
    let eax = null;
    try { eax = u32(withRegs(R, regsOf(meta), () => R.call(0x006861d0, meta.ecx >>> 0, ...row.args))); } catch (e) {
      if (process.env.VAL_DEBUG) console.log(tag, e.stack.split('\n').slice(0, 8).join('\n'));
      bad.push(`${tag}: stopped: ${stopOf(e)}`);
    }
    if (eax !== null) {
      if (eax !== u32(row.eax)) bad.push(`${tag}: eax ${eax | 0}, the original's ${row.eax | 0}`);
      const d = hexDiff(m, S, row.frame).concat(hexDiff(m, u32(E + 4), row.slots));
      if (d.length) bad.push(`${tag}: frame bytes differ at ${d.map(a => 'S+' + (parseInt(a, 16) - S).toString(16)).join(' ')}`);
      const mine = new Set(log.map(x => x[0]).filter(a => a < E - 0x10000 || a >= E + 0x40));
      const theirs = new Set(row.w.map(x => x[0]));
      // 00609ae0 sets the low byte of a local (0060a6fb) and stores the
      // whole dword at 00d516e0 (0060a704): the upper three bytes are what
      // earlier calls left on the stack, return addresses among them, which
      // a port does not push. Out here only; the recorded calls compare them
      const left = a => a > 0x00d516e0 && a < 0x00d516e4;
      if ([...mine].some(a => !theirs.has(a)) || row.w.some(([a, v]) => m.u8(a) !== v && !left(a))) bad.push(`${tag}: bytes written outside the stack differ`);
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
  test(`${cs.save}: 006861d0 from real states with varied arguments: eax, frame and bytes written as the original's`,
    { skip: cs.skip || (!fs.existsSync(path.join(cs.CDIR, 'vary.json')) && 'no vary.json') }, () => {
      const V = varyOf(cs);
      const bad = [];
      let n = 0;
      for (const [name, b] of Object.entries(V.bases)) {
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
  const src = fs.readFileSync(path.join(__dirname, '..', 'game', 'game-day-val.js'), 'utf8');
  const all = [...new Set([...src.matchAll(/h\('([^']+)'\)/g)].map(x => x[1]))];
  console.log('hit', JSON.stringify([...VAL.HIT].sort()));
  console.log('not hit (fixed labels)', JSON.stringify(all.filter(k => !VAL.HIT.has(k))));
  assert.ok(VAL.HIT.size > 0);
});

// ---- the steps ---------------------------------------------------------------

for (const save of ['222', '222-d226', '222-d231']) {
  test(`${save}: SHORTLIST steps: no differences or errors, none stops at 006861d0 or a port of this file`,
    { skip: !has(save) && 'no ' + save }, () => {
      const rows = W2S.runSave(save, { only: new Set(['006a3450']) }).rows;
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
  const file = path.join(__dirname, '..', 'game', 'game-day-val.js');
  const src = fs.readFileSync(file, 'utf8');
  assert.strictEqual(src.split(from).length, 2, `once in the source: ${from}`);
  const mod = { exports: {} };
  new Function('module', 'require', src.replace(from, to)).call({}, mod, p => require(path.join(path.dirname(file), p)));
  return mod.exports.PORTS;
}
const plantAll = Pt => R => { for (const [a, f] of Object.entries(Pt)) R.ports.set(Number(a), f); };

const PLANTS = [
  // a season's mean without the substitute's matches
  ["const g = i16(m.u16(u32(e + 4))) + i16(m.u16(u32(e + 6)));", "const g = i16(m.u16(u32(e + 4)));"],
  // fewer than 20 matches: the default weighs one match less
  ["return ((20 - g) * x + v)", "return ((19 - g) * x + v)"],
  // the best positions: from 14 down
  ["for (let l = 0xf; l >= 0xa; l--) {", "for (let l = 0xe; l >= 0xa; l--) {"],
  // the judge's error one more
  ["const err = i16(rem(s, (0x15 - bl) << 1) + bl - 0x15);", "const err = i16(rem(s, (0x15 - bl) << 1) + bl - 0x14);"],
  // the ids' sum for their product (00723b29 reads it before add esp)
  ["(rem(s2, 0x28) + bl * 3)", "(rem(s, 0x28) + bl * 3)"],
  // a judge's quality without its half point
  ["* bl + K(0x00ab5ec8))));", "* bl)));"],
  // the same club counts as the same nation
  ["h('2960:club'); return lo(eax, 2);", "h('2960:club'); return lo(eax, 3);"],
  // the clubs' nations not compared
  ["h('2960:club-nation'); return lo(eax, 2);", "h('2960:club-nation'); return lo(eax, 1);"],
  // the first rating a table entry too high
  ["const pts = v => i16(m.u16(u32(p(0x1c) + 2 * i8(v))));", "const pts = v => i16(m.u16(u32(p(0x1c) + 2 * i8(v) + 2)));"],
  // the goalkeeper's rating not squared
  ["return (Math.imul(x, r(0x84)) - 0x12c) | 0;", "return (x * 20 - 0x12c) | 0;"],
  // the condition below 9000: one point less off
  ["h('87b6'); ebp = (ebp + div(di * 3, 100) - 0x118)", "h('87b6'); ebp = (ebp + div(di * 3, 100) - 0x117)"],
  // the mean over one more
  ["ebp = (d(0x14) + div(ebp, bl)) | 0;", "ebp = (d(0x14) + div(ebp, bl + 1)) | 0;"],
  // over 150 not doubled
  ["ebp = ftol((x + x) + K(0x00adb7e8)) | 0;", "ebp = ftol(x + K(0x00adb7e8)) | 0;"],
  // the season's days 30 more
  ["const n = d(0x34); return", "const n = d(0x34) + 30; return"],
  // a value under 1: the fit taken off
  ["h('9c7d'); val = (val + fit)", "h('9c7d'); val = (val - fit)"],
  // too poor: 400000 less
  ["return u32(x - 0x7a120);", "return u32(x - 0x61a80);"],
  // the opinions' signs
  ["nation ? 10 : 20)) | 0;", "nation ? -10 : -20)) | 0;"],
  // at the club a short time: 4 more
  ["{ h('9bc1'); atLeast(5, 0x00adb5f8); }", "{ h('9bc1'); atLeast(4, 0x00adb5f0); }"],
  // a negative fit times the value
  ["val = Math.imul(0x1f4 - val, fit);", "val = Math.imul(val, fit);"],
  // the manager's part not capped
  ["h('aaa6:top'); sum = top;", "h('aaa6:top');"],
  // too old: the least not kept
  ["h('acf2'); q = x;", "h('acf2');"],
  // the all-round rating against 0x24
  ["if (n > 0x23) {", "if (n > 0x26) {"],
  // a mood under 10 weighs 51
  ["h('b25e'); v = (v + (0xa - r(0x100, 0)) * 0x32)", "h('b25e'); v = (v + (0xa - r(0x100, 0)) * 0x33)"],
  // a low vf 0xb8: 9 off
  ["h('792e'); edi = (edi - 0xa)", "h('792e'); edi = (edi - 9)"],
  // an older person's mean mark not capped
  ["h('7be0'); x = y;", "h('7be0');"],
];

// per plant, a recorded call that reports it (found by running every call);
// VAL_FULL=1 looks through every recorded call again
const BY = [
  '222-d231:v3-0',
  '222-d231:v3-0',
  '222-d231:v3-3',
  '222-d231:v3-4',
  '222-d231:v125-2864',
  '222-d231:v3-3',
  '222-d231:s3-00722960-0',
  '222-d231:v3-5222',
  '222-d231:v3-67',
  '222-d231:v3-3',
  '222-d231:v3-5338',
  '222-d231:v3-0',
  '222-d231:v3-5',
  '222-d231:v3-2',
  '222-d231:v3-5338',
  '222:v527-978',
  '222-d231:v3-0',
  '222-d231:v3-0',
  '222-d231:v3-0',
  '222-d231:v3-6575',
  '222:v1911-1279',
  '222-d231:v3-93',
  '222-d231:v3-2',
  '222-d231:v3-19',
  '222-d231:v125-1002',
];

test('planted faults on the recorded paths are reported; the unplanted code reports nothing', { skip: SAVES.some(cs => cs.skip) && 'no samples' }, () => {
  const find = (save, k) => {
    const cs = SAVES.find(x => x.save === save), ix = cs.index();
    return [cs, k, ix.calls[k] || ix.cases[k]];
  };
  const cases = BY.map(x => find(...x.split(':')));
  const missed = [];
  if (!FULL) {
    assert.strictEqual(BY.length, PLANTS.length);
    // by step: a step's state is loaded once
    for (const i of BY.map((_, j) => j).sort((a, b) => (BY[a] < BY[b] ? -1 : 1))) {
      const [cs, k, rec] = cases[i];
      assert.ok(rec, BY[i]);
      assert.strictEqual(runOne(cs, k, rec).diffs, 0, `unplanted ${BY[i]}`);
      if (!(runOne(cs, k, rec, plantAll(variant(...PLANTS[i]))).diffs > 0)) missed.push(PLANTS[i][1]);
    }
  } else {
    // (the unplanted code runs every recorded call in the tests above)
    let left = PLANTS.map(x => ({ to: x[1], ports: variant(...x) }));
    for (const cs of [SAVES[2], SAVES[0], SAVES[1]]) {
      const all = Object.assign({}, cs.index().calls, cs.index().cases);
      for (const k of Object.keys(all).sort((a, b) => all[a].step - all[b].step)) {
        if (!left.length) break;
        left = left.filter(x => !(runOne(cs, k, all[k], plantAll(x.ports)).diffs > 0));
      }
    }
    missed.push(...left.map(x => x.to));
  }
  console.log('plants', PLANTS.length, 'not reported', JSON.stringify(missed));
  assert.deepStrictEqual(missed, []);
});
