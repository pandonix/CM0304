// W2-SLV: a person's value 00678810 and the small functions under it
// (src/game/game-day-slv.js; docs/game-day.md, W2-SLV) against the
// original:
//  - each original call of 00678810 recorded by
//    tools/game-oracle/w2slv_cases.py (the SHORTLIST L2 steps that reach
//    it on 222, 222-d226, 222-d231) runs as ported: 0 differences (heap,
//    .data, the allocator, the counters, eax in full);
//  - the calls of the small functions recorded there: the same;
//  - the SHORTLIST steps: no differences or errors, none stops at
//    00678810 or a port of this file;
//  - faults planted on the paths the recorded calls take are reported.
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
const SLV = require('../game/game-day-slv.js');
const { withRegs } = require('../game/game-rules-base.js');
const regsOf = meta => (meta.regs ? { eax: meta.regs.eax, ebx: meta.regs.ebx, ebp: meta.regs.ebp, esi: meta.regs.esi, edi: meta.regs.edi } : {});

const u32 = v => v >>> 0;
const hx = a => (+a).toString(16).padStart(8, '0');
const MINE = new Set(Object.keys(SLV.PORTS).map(hx));
const line = r => `${r.call}/${r.callee} @${r.n}: ${r.status} ${r.at || ''} ${r.error || r.diffs || ''}`;
const has = s => fs.existsSync(path.join(W2S.STEPS_DIR, s, 'index.json'));

test('game-day-slv.js: every port has a SPEC entry', () => {
  assert.deepStrictEqual(Object.keys(SLV.PORTS).filter(a => !SLV.SPEC[a]), []);
});

// ---- the recorded calls (w2slv_cases.py) ------------------------------------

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
  const CDIR = path.join(ROOT, 'copy', 'game-oracle', 'w2slv', save);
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
  for (const [a, f] of Object.entries(SLV.PORTS)) R.ports.set(Number(a), f);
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

// one recorded call (00678810 or a small function): from its pre to its
// post; one working copy per step
const works = new Map();
function runOne(cs, name, rec, plant) {
  const key = cs.save + '/' + rec.step;
  if (!works.has(key)) { works.clear(); works.set(key, work(cs.baseState(rec.step))); }
  const wk = works.get(key);
  wk.reset();
  wk.put(read(path.join(cs.CDIR, name + '-pre.cmgs')));
  const base = cs.baseState(rec.step);
  const st = Object.assign({}, wk.W, { files: new Map(base.files), finds: base.finds, vfs: base.vfs });
  const meta = st.meta;
  const { R } = runtime(st);
  if (plant) plant(R);
  const fn = rec.fn ? parseInt(rec.fn, 16) : 0x00678810;
  let eax;
  try { eax = withRegs(R, regsOf(meta), () => R.call(fn, meta.ecx >>> 0, ...meta.args.slice(0, SLV.SPEC[fn].args))); } catch (e) {
    return { stopped: stopOf(e), diffs: 1, first: [], same: [] };
  }
  wk.put(read(path.join(cs.CDIR, name + '-post.cmgs')));
  const d = diffFast(wk.W, R, (eax >>> 0) !== (wk.W.meta.eax >>> 0));
  return { diffs: d.n, first: d.first, same: d.same, eax: eax >>> 0, want: wk.W.meta.eax >>> 0 };
}

const SAVES = ['222', '222-d226', '222-d231'].map(caseSet);
const show = (name, r) => `${name}: ${r.stopped || ''} ${r.diffs} ${JSON.stringify(r.first)} ${JSON.stringify(r.same)} eax ${hx(r.eax || 0)} want ${hx(r.want || 0)}`;

for (const cs of SAVES) {
  test(`${cs.save}: each recorded call of 00678810 gives 0 differences (eax in full)`, { skip: cs.skip }, () => {
    const calls = cs.index().calls;
    const names = Object.keys(calls);
    assert.ok(names.length > 0);
    const bad = [];
    for (const name of names) {
      const r = runOne(cs, name, calls[name]);
      if (r.diffs) bad.push(show(name, r));
    }
    console.log(cs.save, '00678810 calls', names.length, 'bad', bad.length);
    assert.deepStrictEqual(bad.slice(0, 20), []);
  });

  test(`${cs.save}: each recorded call of the small functions gives 0 differences`, { skip: cs.skip }, () => {
    const cases = cs.index().cases;
    const bad = [];
    const seen = {};
    for (const name of Object.keys(cases)) {
      const r = runOne(cs, name, cases[name]);
      seen[cases[name].fn] = (seen[cases[name].fn] || 0) + 1;
      if (r.diffs) bad.push(show(name, r));
    }
    console.log(cs.save, JSON.stringify(seen));
    assert.deepStrictEqual(bad, []);
  });
}

// the branch labels the recorded calls reached (the others are listed in
// the docs section as untested)
test('the branch labels reached by the recorded calls', { skip: SAVES[0].skip }, () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'game', 'game-day-slv.js'), 'utf8');
  const all = [...new Set([...src.matchAll(/h\('([^']+)'\)/g)].map(x => x[1]))];
  console.log('hit', JSON.stringify([...SLV.HIT].sort()));
  console.log('not hit (fixed labels)', JSON.stringify(all.filter(k => !SLV.HIT.has(k))));
  assert.ok(SLV.HIT.size > 0);
});

// ---- the steps ---------------------------------------------------------------

for (const save of ['222', '222-d226', '222-d231']) {
  test(`${save}: SHORTLIST steps: no differences or errors, none stops at 00678810 or a port of this file`,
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
  const file = path.join(__dirname, '..', 'game', 'game-day-slv.js');
  const src = fs.readFileSync(file, 'utf8');
  assert.ok(src.includes(from), from);
  const mod = { exports: {} };
  new Function('module', 'require', src.replace(from, to)).call({}, mod, p => require(path.join(path.dirname(file), p)));
  return mod.exports.PORTS;
}
const plantAll = Pt => R => { for (const [a, f] of Object.entries(Pt)) R.ports.set(Number(a), f); };

const PLANTS = [
  // the reputation term: 0.43 x - 430 taken as 0.43 x + 430
  ['f64(m, 0x00bfd950) - f64(m, 0x00bfd948)', 'f64(m, 0x00bfd950) + f64(m, 0x00bfd948)'],
  // the second club's floor 0.75 taken as 0.625
  ['if (ax > 0x1a5e && esi !== 0) fl = 0x00ab6d28;', 'if (ax > 0x1a5e && esi !== 0) fl = 0x00beaea8;'],
  // the larger of the slot value and the value 16 more
  ["h('8810:slot-max'); ebx = u32(d(0x10)); }", "h('8810:slot-max'); ebx = u32(d(0x10) + 16); }"],
  // the halving tested against 2 instead of 1
  ['if (m.u8(u32(c + 0xa3)) !== 1)', 'if (m.u8(u32(c + 0xa3)) !== 2)'],
  // the age difference taken the other way round
  ['const bl = i8((ax & 0xff) - (al & 0xff));', 'const bl = i8((al & 0xff) - (ax & 0xff));'],
  // the club byte 2's factor 1.025 a little more
  ["st = tmax(fild(0x10) * f64(m, 0x00beddb8), 0xfa);", "st = tmax(fild(0x10) * f64(m, 0x00beddb8) * 1.001, 0xfa);"],
  // kind 3's factor 0.9 a little more
  ["st = floor100(fild(0x10) * f64(m, 0x00afbe08), -500);", "st = floor100(fild(0x10) * f64(m, 0x00afbe08) * 1.001, -500);"],
  // the other person's vf 0x164 centred on 19
  ['wd(0x20, i8(al) - 0x14);', 'wd(0x20, i8(al) - 0x13);'],
  // the cap 40000 one less
  ["h('8810:max40000'); wd(0x10, 0x9c40);", "h('8810:max40000'); wd(0x10, 0x9c3f);"],
  // 00752b60: the word +0x66 summed
  ['m.u16(u32(eax + 0x64))', 'm.u16(u32(eax + 0x66))'],
  // 007b5390: the byte +7
  ['return lo(y, m.u8(u32(y + 6)));', 'return lo(y, m.u8(u32(y + 7)));'],
  // 007b4920: the "at" word added twice
  ["h('4920:at'); m.w16(p2, m.u16(p2) + m.u16(u32(E - 0xc)));", "h('4920:at'); m.w16(p2, m.u16(p2) + 2 * m.u16(u32(E - 0xc)));"],
  // 00810750: the record's word read from +0x2a
  ['m.w16(rec, m.u16(u32(it + 0x28)));', 'm.w16(rec, m.u16(u32(it + 0x2a)));'],
  // 00810750: the entry n - key + 1
  ["const ix = dl < 2 ? (n - 1) & 0xff : (n - dl) & 0xff;", "const ix = dl < 2 ? (n - 1) & 0xff : (n - dl + 1) & 0xff;"],
];

test('planted faults on the recorded paths are reported; the unplanted code reports nothing', { skip: SAVES.some(cs => cs.skip) && 'no samples' }, () => {
  // the smallest sample first; a plant counts as reported at its first difference
  const order = [SAVES[2], SAVES[0], SAVES[1]];
  const reported = Pt => order.some(cs => {
    const all = Object.assign({}, cs.index().calls, cs.index().cases);
    return Object.keys(all).some(n => runOne(cs, n, all[n], plantAll(Pt)).diffs > 0);
  });
  const missed = PLANTS.filter(([from, to]) => !reported(variant(from, to))).map(x => x[1]);
  console.log('plants not reported', JSON.stringify(missed));
  assert.deepStrictEqual(missed, []);
  assert.ok(!reported(SLV.PORTS), 'unplanted');
});
