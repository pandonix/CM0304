// W2-CDE: the two checks before a person is approached 006cd820, 006c1920
// and the small functions under them (src/game/game-day-cde.js;
// docs/game-day.md, W2-CDE) against the original:
//  - each original call of the two recorded by
//    tools/game-oracle/w2cde_cases.py (under the SHORTLIST steps of 222,
//    222-d226, 222-d231) runs as ported, the functions not ported here
//    (FRONTIER) taken from the record: 0 differences at each of their
//    entries (heap, .data, the allocator, the counters, the frames up to
//    the call's arguments and the pushed arguments) and at the return (the
//    same, and eax in full);
//  - the calls of the small functions recorded there: the same;
//  - the SHORTLIST steps: no differences or errors, none stops at a port
//    of this file;
//  - faults planted on the paths the recorded calls take are reported.
// The default run takes a fixed sample of the calls (those covering a new
// branch edge, and every SAMPLE-th); CDE_FULL=1 takes all of them.
// Heavy (replays of the day's records): run it alone through heavy.sh.
// CDE_NO_STEPS=1 leaves the steps out.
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
const CDE = require('../game/game-day-cde.js');
const { withRegs } = require('../game/game-rules-base.js');
const regsOf = meta => (meta.regs ? { eax: meta.regs.eax, ebx: meta.regs.ebx, ebp: meta.regs.ebp, esi: meta.regs.esi, edi: meta.regs.edi } : {});

const u32 = v => v >>> 0;
const hx = a => (+a).toString(16).padStart(8, '0');
const MINE = new Set(Object.keys(CDE.PORTS).map(hx));
const line = r => `${r.call}/${r.callee} @${r.n}: ${r.status} ${r.at || ''} ${r.error || r.diffs || ''}`;
const has = s => fs.existsSync(path.join(W2S.STEPS_DIR, s, 'index.json'));

const FULL = !!process.env.CDE_FULL;
const SAMPLE = 8;

test('game-day-cde.js: every port has a SPEC entry', () => {
  assert.deepStrictEqual(Object.keys(CDE.PORTS).filter(a => !CDE.SPEC[a]), []);
});

// ---- the recorded calls (w2cde_cases.py) ------------------------------------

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
  const CDIR = path.join(ROOT, 'copy', 'game-oracle', 'w2cde', save);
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
  for (const [a, f] of Object.entries(CDE.PORTS)) R.ports.set(Number(a), f);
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
function stackDiff(want, R, lo, hi, skip) {
  const g = want.regions.stack;
  const out = [];
  for (let a = lo; a < hi; a++) {
    if (skip && skip.includes(u32(a & ~3))) continue;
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

// one recorded call: from its pre to its post, the frontier spliced; one
// working copy per step
// bytes below the entry esp of the frame, and of stack arguments, of the
// two functions
const FRONTIER = [0x0069a510, 0x0077d910, 0x0077e0d0, 0x005d8670, 0x0067e930, 0x007fded0];
const FRAMES = { 0x006cd820: [0xa0, 0x10], 0x006c1920: [0x14, 8] };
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
  const FRAME = FRAMES[fn] ? FRAMES[fn][0] : 0;
  const E = u32(meta.esp - 4), S = u32(E - FRAME);
  // the stack above the entry up to its top: the argument slots and the
  // callers' frames (006cd820's byte *how lies there)
  const TOP = u32(st.regions.stack.lo + st.regions.stack.len);
  const bad = [];
  let next = 0;
  const fr = rec.frontier || [];
  // the open ports' entry esps: there the original keeps a return address
  // (a port does not write it), so those dwords are left out below
  const open = [];
  const ras = () => open.slice(1);
  // (the runs of the ports loaded from the other modules would hide a
  // frontier function that a later stream ports: they are replaced here)
  for (const fa of FRONTIER) R.ports.set(fa, R2 => {
    const x = fr[next++];
    if (!x) throw new Error(`${name}: call ${next} of the frontier (${hx(fa)}), the original makes ${fr.length}`);
    if (x.fn !== hx(fa)) throw new Error(`${name}: ${hx(fa)}, the original calls ${x.fn} there`);
    wk.reset();
    wk.put(read(path.join(cs.CDIR, x.name + '-pre.cmgs')));
    const d = diffFast(wk.W, R2, false);
    if (d.n) bad.push(`${x.name}: ${d.n} at entry ${JSON.stringify(d.first)} ${JSON.stringify(d.same)}`);
    if (u32(R2.sp + 4) !== wk.W.meta.esp) bad.push(`${x.name}: esp ${hx(R2.sp)} want ${hx(wk.W.meta.esp - 4)}`);
    const sd = stackDiff(wk.W, R2, u32(R2.sp + 4), TOP, ras());
    if (sd.length) bad.push(`${x.name} (${x.fn}): stack bytes differ at ${sd.map(a => 'E' + (parseInt(a, 16) - E)).join(' ')}`);
    wk.put(read(path.join(cs.CDIR, x.name + '-post.cmgs')));
    loadInto(R2, state(), R2.sp);
    // what the callee wrote into its callers' frames (0069a510's record is
    // a local of 006cd820), compared equal at the entry above
    const g = wk.W.regions.stack, skip = ras();
    for (let a = u32(R2.sp + 4); a < TOP; a++) if (!skip.includes(u32(a & ~3))) R2.m.w8(a, g.buf[a - g.lo]);
    return wk.W.meta.eax >>> 0;
  });
  if (plant) plant(R);
  for (const a of Object.keys(CDE.PORTS)) {
    const f = R.ports.get(Number(a));
    R.ports.set(Number(a), (R2, ...v) => {
      open.push(u32(R2.sp));
      try { return f(R2, ...v); } finally { open.pop(); }
    });
  }
  let eax;
  try { eax = withRegs(R, regsOf(meta), () => R.call(fn, meta.ecx >>> 0, ...meta.args.slice(0, CDE.SPEC[fn].args))); } catch (e) {
    if (process.env.CDE_DEBUG) console.log(name, e.stack.split('\n').slice(0, 12).join('\n'));
    return { stopped: stopOf(e), diffs: 1, first: [], same: [], bad };
  }
  if (next !== fr.length) bad.push(`${name}: ${next} calls of the frontier, the original makes ${fr.length}`);
  wk.reset();
  wk.put(read(path.join(cs.CDIR, name + '-pre.cmgs')));
  wk.put(read(path.join(cs.CDIR, name + '-post.cmgs')));
  const d = diffFast(wk.W, R, (eax >>> 0) !== (wk.W.meta.eax >>> 0));
  {
    // the frame left behind (with the saved registers) of the two
    // functions, and for every one the argument slots and callers' frames
    const sd = stackDiff(wk.W, R, S, E).concat(stackDiff(wk.W, R, u32(E + 4), TOP));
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
  test(`${cs.save}: each recorded call of 006cd820 and 006c1920 gives 0 differences (frame, eax in full)`, { skip: cs.skip }, () => {
    const calls = cs.index().calls;
    const names = pickOf(calls);
    assert.ok(names.length > 0);
    const bad = [];
    const n = {}, spliced = {};
    for (const name of names) {
      const r = runOne(cs, name, calls[name]);
      n[calls[name].fn] = (n[calls[name].fn] || 0) + 1;
      for (const x of calls[name].frontier) spliced[x.fn] = (spliced[x.fn] || 0) + 1;
      if (r.diffs) bad.push(show(name, r));
    }
    console.log(cs.save, 'calls', JSON.stringify(n), 'of', Object.keys(calls).length, 'spliced', JSON.stringify(spliced), 'bad', bad.length);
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
  const src = fs.readFileSync(path.join(__dirname, '..', 'game', 'game-day-cde.js'), 'utf8');
  const all = [...new Set([...src.matchAll(/h\('([^']+)'\)/g)].map(x => x[1]))];
  console.log('hit', JSON.stringify([...CDE.HIT].sort()));
  console.log('not hit (fixed labels)', JSON.stringify(all.filter(k => !CDE.HIT.has(k))));
  assert.ok(CDE.HIT.size > 0);
});

// ---- the steps ---------------------------------------------------------------

for (const save of ['222', '222-d226', '222-d231']) {
  test(`${save}: SHORTLIST steps: no differences or errors, none stops at a port of this file`,
    { skip: process.env.CDE_NO_STEPS ? 'CDE_NO_STEPS' : !has(save) && 'no ' + save }, () => {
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
  const file = path.join(__dirname, '..', 'game', 'game-day-cde.js');
  const src = fs.readFileSync(file, 'utf8');
  assert.strictEqual(src.split(from).length, 2, from);
  const mod = { exports: {} };
  new Function('module', 'require', src.replace(from, to)).call({}, mod, p => require(path.join(path.dirname(file), p)));
  return mod.exports.PORTS;
}
const plantAll = Pt => R => { for (const [a, f] of Object.entries(Pt)) R.ports.set(Number(a), f); };

const PLANTS = [
  // 006cd820: the wage share on the wrong side of 10000
  ["if ((wage | 0) < 0x2710) f -=", "if ((wage | 0) >= 0x2710) f -="],
  // 006cd820: the budget compared with half the wage
  ["< (wage | 0) * f) return fail('budget')", "< (wage | 0) * f * 0.5) return fail('budget')"],
  // 006cd820: an approach stored as 1
  ["eax = how; m.w8(how, 0); }", "eax = how; m.w8(how, 1); }"],
  // 006cd820: the way "now" not taken over
  ["h('d820:now'); m.w8(how, m.u8(u32(S + 0x17)));", "h('d820:now');"],
  // 006cd820: the way "later" not taken over
  ["h('d820:later'); m.w8(how, m.u8(u32(S + 0x15)));", "h('d820:later');"],
  // 006cd820: the money's limit left out for "now"
  ["if (now > money) {", "if (false) {"],
  // 006c1920: esi kept where edi belongs (the wage read at +0x14 is not reported: no
  // recorded call is refused for its wage)
  ["'edi');\n    const S = u32(E - 0x14);\n    let ebx = r0.ebx, ebp = 0", "'esi');\n    const S = u32(E - 0x14);\n    let ebx = r0.ebx, ebp = 0"],
  // 006c6d40: 183 days taken as 283
  ["0x009761a0, DATE, 0xb7", "0x009761a0, DATE, 0x11b"],
  // 006c6d40: *how 1 taken as 2
  ["if (how !== 0) m.w8(how, 1);", "if (how !== 0) m.w8(how, 2);"],
  // 006c0820: *how 2 taken as 3
  ["setHow(2);", "setHow(3);"],
  // 006c0820: the price not halved
  ["eax = u32(div(u32(eax + m.u32(price)), 2));", "eax = u32(eax + m.u32(price));"],
  // 006c0820: no fee for a person out of contract
  ["eax = u32(C(R, S - 0xc, rg(), 0x0067ff50, eax, c, 1));", "eax = 0;"],
  // 0067ff50: the share of the club taken by 4
  ["esi = u32(div(edi, 3));", "esi = u32(div(edi, 4));"],
  // 00764e80: a week of 8 days
  ["return u32(div(Math.imul(n, x), 7));", "return u32(div(Math.imul(n, x), 8));"],
  // 007635b0: three years from 28 on
  ["age < 0x1c ? 3 : 2));\n    h(", "age < 0x1c ? 2 : 3));\n    h("],
  // 00764f50: the years compared the wrong way (y >= ty is not reported)
  ["return lo(eax, y > ty ||", "return lo(eax, y < ty ||"],
  // 006caf50: an injured person approached
  ["hurt = al() ? 1 : 0;", "hurt = 0;"],
  // 006caf50, kind 6: no contract long enough (the two refusals by the
  // person's kind left out are not reported: no recorded call meets them)
  ["if (i8(eax) <= 1) return no('6-years');", "if (i8(eax) <= 100) return no('6-years');"],
  // 006c5250: 28 days taken as 280
  ["u32(eax + 8), 0x1c));", "u32(eax + 8), 0x118));"],
  // 006c7fe0: the list's start kept in place of the cursor (the cursor not
  // put back is not reported: it is 0 before and after in the recorded
  // calls; nor the team's test the wrong way: no recorded offer gets there)
  ["m.w32(u32(E + 4), m.u32(u32(l + 0xc)));", "m.w32(u32(E + 4), m.u32(u32(l + 4)));"],
  // 006c2aa0: the byte +0x4a read one off
  ["m.u8(u32(eax + 0x4a))", "m.u8(u32(eax + 0x4b))"],
  // 006c47b0: the entry's id at +4
  ["if (m.u32(e) === id) return e;", "if (m.u32(u32(e + 4)) === id) return e;"],
  // 008075f0: a competition of another nation counted as the same
  ["edi !== nation()) who = 2;", "edi !== nation()) who = 1;"],
  // 00807710: the kinds swapped
  ["def(0x00807710, 2, 'u32', ruleFor(2));", "def(0x00807710, 2, 'u32', ruleFor(1));"],
  // 00807830: another competition answered with 1 (its rule's test is not
  // reached: no recorded pair is of the same competition)
  ["{ h('7830:other'); return 0; }", "{ h('7830:other'); return 1; }"],
  // 008086b0: the second rule refuses 100 too early (one too late is not
  // reported: no recorded count is at the limit)
  ["if (i16(eax) >= m.i8(u32(ebx + 0xa))) return no('second');", "if (i16(eax) + 100 >= m.i8(u32(ebx + 0xa))) return no('second');"],
  // 00755ec0: the count one too high
  ["return lo16(eax, m.i8(u32(E - 9)));", "return lo16(eax, m.i8(u32(E - 9)) + 1);"],
  // 007295b0: the club not compared
  ["vb(R.m, p), 0x98)) !== club) return 0;", "vb(R.m, p), 0x98)) === 0) return 0;"],
  // 00755de0: people the test refuses counted
  ["skip = (eax & 0xff) === 0;", "skip = false;"],
  // 008067b0: a permit asked for where none is needed
  ["if ((eax & 0xff) !== 0) return no('no-permit');", "if ((eax & 0xff) === 0) return no('no-permit');"],
  // 00809700: a permit not asked for
  ["if ((eax & 0xff) === 0) return lo(eax, 0x50);\n      // untested from here", "if ((eax & 0xff) === 0) return lo(eax, 0x51);\n      // untested from here"],
  // 00722d10: the contract's +4
  ["return c === 0 ? 0 : R.m.u32(u32(c + 8));", "return c === 0 ? 0 : R.m.u32(u32(c + 4));"],
];

// the recorded call that reports each plant, in PLANTS' order (found by
// CDE_FIND=1, which searches all of them and prints this list)
const KILLS = [
  ['222-d231', 's125-006cd820-0'],
  ['222-d231', 's125-006cd820-1'],
  ['222-d231', 's29-006cd820-0'],
  ['222', 's29-006cd820-1'],
  ['222', 's627-006cd820-7'],
  ['222', 's1297-006cd820-2'],
  ['222-d231', 's3-006c1920-0'],
  ['222-d231', 's3-006c6d40-0'],
  ['222', 's627-006cd820-7'],
  ['222-d231', 's29-006cd820-4'],
  ['222-d231', 's29-006cd820-4'],
  ['222-d231', 's29-006c0820-2'],
  ['222-d231', 's3-0067ff50-23'],
  ['222-d231', 's3-00764e80-0'],
  ['222-d231', 's29-007635b0-0'],
  ['222-d231', 's29-00764f50-0'],
  ['222-d231', 's317-006caf50-2'],
  ['222-d226', 's1323-006caf50-19'],
  ['222-d231', 's29-006c5250-0'],
  ['222-d231', 's29-006c7fe0-0'],
  ['222-d231', 's3-006c2aa0-0'],
  ['222-d231', 's29-006c47b0-0'],
  ['222-d231', 's125-008075f0-1244'],
  ['222-d231', 's125-00807710-1244'],
  ['222-d231', 's3-00807830-0'],
  ['222', 's937-008086b0-159'],
  ['222', 's937-00755ec0-0'],
  ['222-d226', 's553-007295b0-0'],
  ['222-d231', 's125-00755de0-204'],
  ['222-d231', 's3-008067b0-4'],
  ['222-d231', 's29-00809700-0'],
  ['222-d231', 's29-00722d10-0'],
];

test('planted faults on the recorded paths are reported; the unplanted code reports nothing', { skip: SAVES.some(cs => cs.skip) && 'no samples' }, () => {
  const reports = (cs, n, all, put) => {
    const r = runOne(cs, n, all[n], put);
    return r.diffs > 0;
  };
  const allOf = cs => Object.assign({}, cs.index().calls, cs.index().cases);
  if (process.env.CDE_FIND) {
    // the smallest sample first, cases of the changed function first
    const src = fs.readFileSync(path.join(__dirname, '..', 'game', 'game-day-cde.js'), 'utf8');
    for (const [i, [from, to]] of PLANTS.entries()) {
      if (KILLS[i]) { console.log(`  ${JSON.stringify(KILLS[i])},`); continue; }
      const defs = [...src.slice(0, src.indexOf(from) + from.length).matchAll(/def\(0x([0-9a-f]{8})/g)];
      const fn = defs[defs.length - 1][1];
      const put = plantAll(variant(from, to));
      let kill = null, runs = 0;
      for (const cs of [SAVES[2], SAVES[0], SAVES[1]]) {
        const all = allOf(cs);
        const names = Object.keys(all).sort((a, b) => (all[b].fn === fn) - (all[a].fn === fn));
        const n = names.find(x => { runs++; return reports(cs, x, all, put); });
        if (n) { kill = [cs.save, n]; break; }
      }
      console.log(`  ${JSON.stringify(kill)},   // ${fn} after ${runs}: ${to.replace(/\n/g, ' ').slice(0, 70)}`);
    }
    return;
  }
  assert.strictEqual(KILLS.length, PLANTS.length);
  const missed = [], false_ = [];
  PLANTS.forEach(([from, to], i) => {
    const cs = SAVES.find(x => x.save === KILLS[i][0]), all = allOf(cs);
    if (!reports(cs, KILLS[i][1], all, plantAll(variant(from, to)))) missed.push(to);
    if (reports(cs, KILLS[i][1], all, plantAll(CDE.PORTS))) false_.push(KILLS[i][1]);
  });
  assert.deepStrictEqual(missed, []);
  assert.deepStrictEqual(false_, [], 'unplanted');
});
