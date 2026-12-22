// W2-CDY: 005dc790, 0069ca50, 007cca30 and the functions under them
// (src/game/game-day-cdy.js; docs/game-day.md, section 47) against the
// original:
//  - each original call recorded by tools/game-oracle/w2cdy_cases.py runs as
//    ported: 0 differences at the return (heap, .data, the allocator, the
//    counters, the whole stack from what the way out gives back up, the
//    callers' frames too, and eax);
//  - the steps under 005df060 and 005dc790: no differences or errors, none
//    stops at a port of this file;
//  - faults planted on the paths the recorded calls take are reported.
// CDY_FULL=1 also runs the calls that cover no new branch edge.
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
const CDY = require('../game/game-day-cdy.js');
const { withRegs } = require('../game/game-rules-base.js');
const regsOf = meta => (meta.regs ? { eax: meta.regs.eax, ebx: meta.regs.ebx, ebp: meta.regs.ebp, esi: meta.regs.esi, edi: meta.regs.edi } : {});

const u32 = v => v >>> 0;
const hx = a => (+a).toString(16).padStart(8, '0');
const MINE = new Set(Object.keys(CDY.PORTS).map(hx));
const line = r => `${r.call}/${r.callee} @${r.n}: ${r.status} ${r.at || ''} ${r.error || r.diffs || ''}`;
const has = s => fs.existsSync(path.join(W2S.STEPS_DIR, s, 'index.json'));

const FULL = !!process.env.CDY_FULL;
const SAMPLE = 8;

test('game-day-cdy.js: every port has a SPEC entry', () => {
  assert.deepStrictEqual(Object.keys(CDY.PORTS).filter(a => !CDY.SPEC[a]), []);
});

// ---- the recorded calls (w2cdy_cases.py) ------------------------------------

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

// (the W2b samples lie in a directory of their own)
const dirOf = save => (has(save) ? path.join(W2S.STEPS_DIR, save) : path.join(ROOT, 'copy', 'game-oracle', 'w2b', 'steps', save));

// one replay of the day's records up to each case's step (one step's base
// kept at a time: the cases are in step order)
function caseSet(save) {
  const DIR = dirOf(save);
  const CDIR = path.join(ROOT, 'copy', 'game-oracle', 'w2cdy', save);
  const skip = !fs.existsSync(path.join(DIR, 'index.json')) ? 'no ' + DIR : !fs.existsSync(path.join(CDIR, 'index.json')) && 'no ' + CDIR;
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
  for (const [a, f] of Object.entries(CDY.PORTS)) R.ports.set(Number(a), f);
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
    // the open files (length -1: the bytes of the base's)
    W.files = new Map(h.files.map(([f, p, mode, pos, writing, dirty, po, n]) =>
      [f, { path: p, mode, pos, writing, dirty, data: po === -1 ? base.files.get(f).data : pay.slice(po, po + n) }]));
    // the files written in the step before the call
    const over = new Map(base.vfs.overlay);
    for (const [f, po, n] of h.vfs.set) over.set(f, pay.slice(po, po + n));
    for (const f of h.vfs.del) over.delete(f);
    W.vfs = { overlay: over, deleted: new Set(h.vfs.deleted), dirs: new Set(h.vfs.dirs) };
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
  const open = fs => JSON.stringify([...fs].sort((p, q) => p[0] - q[0]).map(([f, o]) => [f, o.path, o.mode, o.pos, o.writing, o.data.length]));
  if (open(W.files) !== open(env.files)) return { n: 1, first: ['open files'], same: [] };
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

// what of eax is not compared, with the reason
//  nothing is returned: no caller reads eax (its next use of eax is a load)
//  or it holds a byte in al, and the callers test al
//  005dc790 (005df3b0 loads al from the flag next), 004c18e0, 00555f70: no
//  result; 0075ee80: al, which the callers test
const EAX = { '005dc790': 0, '004c18e0': 0, '00555f70': 0, '0075ee80': 0xff };

// 005dc790 (-1): its frame is aligned to 8, 0x9c bytes of it and 3 pushes
const depthOf = (d, E) => (d === -1 ? E - (((E - 4) & ~7) >>> 0) + 0x9c + 12 : d);

// one recorded call: from its pre to its post; one working copy per step. Every record is a change from the
// step's pre record.
const works = new Map();
const HITS = new Set();
function runOne(cs, name, rec, plant) {
  const key = cs.save + '/' + rec.step;
  if (!works.has(key)) { works.clear(); works.set(key, work(cs.baseState(rec.step))); }
  const wk = works.get(key);
  const base = cs.baseState(rec.step);
  const state = () => Object.assign({}, wk.W, { finds: base.finds });
  const load = f => { wk.reset(); wk.put(read(path.join(cs.CDIR, f + '.cmgs'))); };
  load(name + '-pre');
  const st = state();
  const meta = st.meta;
  const { R } = runtime(st);
  const fn = parseInt(rec.fn, 16);
  const nargs = CDY.SPEC[fn].args;
  const E = u32(meta.esp - 4), top = (g => u32(g.lo + g.buf.length))(wk.W.regions.stack);   // (the callers' frames too: messages are built there)
  const at = a => { const d = parseInt(a, 16) - E; return 'E' + (d < 0 ? '-' : '+') + Math.abs(d).toString(16); };
  const bad = [];
  if (plant) plant(R);
  const HIT = plant ? plant.HIT : CDY.HIT;
  if (plant) HIT.clear();
  for (const l of CDY.HIT) HITS.add(l);
  CDY.HIT.clear();
  let eax;
  try { eax = withRegs(R, regsOf(meta), () => R.call(fn, meta.ecx >>> 0, ...meta.args.slice(0, nargs))); } catch (e) {
    if (process.env.CDY_DEBUG) console.log(name, e.stack.split('\n').slice(0, 12).join('\n'));
    return { stopped: stopOf(e), diffs: 1, first: [], same: [], bad };
  }
  load(name + '-post');
  const d = diffFast(wk.W, R, (((eax >>> 0) ^ (wk.W.meta.eax >>> 0)) & (EAX[rec.fn] === undefined ? -1 : EAX[rec.fn])) !== 0);
  const depth = depthOf(rec.depth, E);
  const sd = stackDiff(wk.W, R, u32(E - depth), E).concat(stackDiff(wk.W, R, u32(E + 4), top));
  if (sd.length) bad.push(`${name}: frame bytes differ at ${sd.slice(0, +process.env.CDY_BYTES || 8).map(at).join(' ')}`);
  return { diffs: d.n + bad.length, first: d.first, same: d.same, eax: eax >>> 0, want: wk.W.meta.eax >>> 0, bad };
}

const SAVES = ['222', '222-d226', '222-d231', '2003-240', '2004-005', '2007-205', '2023-017'].map(caseSet);
const show = (name, r) => `${name}: ${r.stopped || ''} ${r.diffs} ${JSON.stringify(r.first)} ${JSON.stringify(r.same)} eax ${hx(r.eax || 0)} want ${hx(r.want || 0)} ${(r.bad || []).join('; ')}`;
// the fixed sample: the calls listed in the index as covering a new
// branch edge, and every SAMPLE-th of the others
const pickOf = all => Object.keys(all).filter((n, i) => FULL || all[n].cover || i % SAMPLE === 0);

for (const cs of SAVES) {
  test(`${cs.save}: each recorded call gives 0 differences (heap, .data, the frame, eax in full)`, { skip: cs.skip }, () => {
    const cases = cs.index().cases;
    const bad = [];
    const seen = {};
    for (const name of pickOf(cases)) {
      const r = runOne(cs, name, cases[name]);
      seen[cases[name].fn] = (seen[cases[name].fn] || 0) + 1;
      if (r.diffs) bad.push(show(name, r));
    }
    console.log(cs.save, 'calls', JSON.stringify(seen), 'bad', bad.length);
    assert.deepStrictEqual(bad.slice(0, +process.env.CDY_SHOW || 20), []);
  });
}

// the branch labels the recorded calls reached (the others are listed in
// the docs section as untested)
test('the branch labels reached by the recorded calls', { skip: SAVES[0].skip }, () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'game', 'game-day-cdy.js'), 'utf8');
  const all = [...new Set([...src.matchAll(/h\('([^']+)'\)/g)].map(x => x[1]))];
  for (const l of CDY.HIT) HITS.add(l);
  console.log('hit', JSON.stringify([...HITS].sort()));
  console.log('not hit (fixed labels)', JSON.stringify(all.filter(k => !HITS.has(k))));
  assert.ok(HITS.size > 0);
});

// ---- the steps ---------------------------------------------------------------

const HANDLERS = new Set(['005df060', '005dc790']);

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
  const file = path.join(__dirname, '..', 'game', 'game-day-cdy.js');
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
  // 005dc790: the fewest years; the week he is asked in; the limit of 0x10
  // men; the club's bit; the days before the end he hears of it
  ['if (age(B()) < 0x11) return;', 'if (age(B()) < 0x12) return;'],
  ['if (n % 7 !== today % 7) return;', 'if (n % 7 === today % 7) return;'],
  ['0x00752b60, club(), 0)) < 0x10) {', '0x00752b60, club(), 0)) < 0x7f) {'],
  ['[0x3c, 5], [0x4c, 7]', '[0x3c, 4], [0x4c, 7]'],
  ['() => c.A(0x009761a0, y, 0x46));', '() => c.A(0x009761a0, y, 0x47));'],
  // 0069ca50: the levels, the ages, the factors
  ['} else if (v1 < L3) {', '} else if (v1 < L4) {'],
  ['if (age > 0x17 && k === 4) {', 'if (age > 0x7f && k === 4) {'],
  ['const e = i32(mul(VAL, K(0x00ab6d10)));\n            if (e > lim) return false;', 'const e = i32(mul(VAL, K(0x00afbe08)));\n            if (e > lim) return false;'],
  ['const mix = (n, k) => { h(\'mix\' + n); w(A6, u32(i32(had + n * val)));', 'const mix = (n, k) => { h(\'mix\' + n); w(A6, u32(i32(had + val)));'],
  // 0069ca50, on what the recorded offers take: the kinds, the raise, the
  // days of the old contract and the new, what the offer is marked with
  ["if (b(OPEN) !== 0) { h('d423');", "if (b(OPEN) === 0) { h('d423');"],
  ['level(3) | 0; w(0x4c, L3)', 'level(4) | 0; w(0x4c, L3)'],
  ['c.A(0x00763e60, first, d(KIND));', 'c.A(0x00763e60, first, d(KIND) + 1);'],
  ['m.w32(u32(y + 0x10), val);', 'm.w32(u32(y + 0x10), val + 1);'],
  ['keep(mul(VAL, K(0x00afbe08))); }\n          return true;', 'keep(mul(VAL, K(0x00bee8d0))); }\n          return true;'],
  ['c.X(y, 0x40, mul(A6, f64(m, FACTOR)));', 'c.X(y, 0x40, mul(A6, 1));'],
  ["h('dde2'); m.w8(u32(x + 8), 2);", "h('dde2'); m.w8(u32(x + 8), 1);"],
  ['c.A(0x005dba10, d(0x60), con, x, 1, 1);', 'c.A(0x005dba10, d(0x60), con, x, 1, 0);'],
  // 005dc340: his level or the one asked for
  ['>= (lim | 0);', '< (lim | 0);'],
  // the seasons: the places in the index, the order of a list, what is read
  ['c.a(0x00975440, F1, u32(8 * idx))', 'c.a(0x00975440, F1, u32(8 * idx + 8))', '007cc550'],
  ['if (k === 6 && m.u32(AT) === last) break;', 'if (k === 6) break;', '007cc550'],
  ['m.w32(u32(n + 8), last);', 'm.w32(u32(n + 8), 0);', '007cb950'],
  ['m.w16(L, m.u16(L) + n);', 'm.w16(L, m.u16(L) + n + 1);'],
  ['m.w16(u32(t + 0x5c), b(0x1e));', 'm.w16(u32(t + 0x5c), b(0x1d));'],
  ['m.w16(u32(o + 4), m.u16(u32(year() + 0x3c)));', 'm.w16(u32(o + 4), m.u16(u32(year() + 0x3c)) + 1);'],
  ['m.w32(u32(next + 0x10), m.u32(u32(x + 0x10)));', 'm.w32(u32(next + 0x10), 0);'],
  ['for (const k of [0x10, 0x11, 0x12]) c.A(0x009741a0, F, u32(t + k));', 'for (const k of [0x10, 0x12, 0x11]) c.A(0x009741a0, F, u32(t + k));'],
  // an offer that holds a contract
  ['NONE = 0xfffffff5;', 'NONE = 0xfffffff6;'],
];

test('planted faults on the recorded paths are reported; the unplanted code reports nothing', { skip: SAVES.some(cs => cs.skip) && 'no samples' }, () => {
  // (the third item: the function, for those the file does not make with def)
  // one pass over the calls: each plant on the calls of the function it is
  // in, until one reports it; the source loaded again unchanged (the control)
  // on the same calls
  const file = fs.readFileSync(path.join(__dirname, '..', 'game', 'game-day-cdy.js'), 'utf8');
  const fnOf = from => file.slice(0, file.indexOf(from)).match(/^  def\((0x[0-9a-f]{8})/gm).pop().slice(6);
  const left = PLANTS.map(([from, to, fn]) => ({ to, fn: fn || hx(fnOf(from)), mod: variant(from, to), calls: 0 }));
  const same = variant('', ''), wrong = [];
  for (const cs of SAVES) {
    if (cs.skip) continue;
    const all = cs.index().cases;
    for (const n of Object.keys(all)) {
      const due = left.filter(p => !p.by && p.fn === all[n].fn);
      if (!due.length) continue;
      const r0 = runOne(cs, n, all[n], plantAll(same));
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
