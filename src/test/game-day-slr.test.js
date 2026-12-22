// W2-SLR: the shortlist rebuild 0069de10 and the small functions under it
// (src/game/game-day-slr.js; docs/game-day.md, W2-SLR) against the original:
//  - the SHORTLIST steps of save 222 (006a3450 L1, 006a28a0 L2): no
//    differences, no errors; the steps that gave 0 still give 0, the ones
//    that stopped at 0069de10 now stop past its entry;
//  - each original call of 0069de10 under 006a28a0 recorded by
//    tools/game-oracle/w2slr_cases.py runs as ported, the functions it
//    calls that nobody ported yet (the frontier) taken from the record,
//    up to the place the port stops: the same stop, 0 differences (heap,
//    .data, and 0069de10's own frame on the stack);
//  - the calls of the small functions recorded there: 0 differences (eax
//    in full);
//  - faults planted on the paths these calls take are reported.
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
const SLR = require('../game/game-day-slr.js');
const { withRegs } = require('../game/game-rules-base.js');
// the registers the original held at the call (eax for the ports that
// leave a caller's bits in it; the saved ones for their slots)
const regsOf = meta => (meta.regs ? { eax: meta.regs.eax, ebx: meta.regs.ebx, ebp: meta.regs.ebp, esi: meta.regs.esi, edi: meta.regs.edi } : {});

const u32 = v => v >>> 0;
const hx = a => (+a).toString(16).padStart(8, '0');
const MINE = new Set(Object.keys(SLR.PORTS).map(hx));
const line = r => `${r.call}/${r.callee} @${r.n}: ${r.status} ${r.at || ''} ${r.error || r.diffs || ''}`;
const has = s => fs.existsSync(path.join(W2S.STEPS_DIR, s, 'index.json'));

test('game-day-slr.js: every port has a SPEC entry', () => {
  assert.deepStrictEqual(Object.keys(SLR.PORTS).filter(a => !SLR.SPEC[a]), []);
});

// ---- the steps ---------------------------------------------------------------
// save 222's SHORTLIST steps that give 0 (W2-SHL), and the ones that stopped
// at 0069de10 (L1 n, L2 n + 1)
const OK222 = [166, 424, 452, 502, 550, 602, 674, 704, 736, 792, 846, 870, 906, 984, 1084, 1108, 1134, 1160, 1186,
  1274, 1452, 1474, 1524, 1550, 1576, 1598, 1620, 1642, 1664, 1690, 1838, 1932, 1958, 2138, 2212, 2220, 2226, 2232, 2270];

test('save 222: SHORTLIST steps: no differences or errors, none stops at 0069de10 or a port of this file', { skip: !has('222') && 'no 222' }, () => {
  const rows = W2S.runSave('222', { only: new Set(['006a3450', '006a28a0']) }).rows;
  const l1 = rows.filter(r => r.callee === '006a3450');
  assert.strictEqual(l1.length, 73);
  for (const n of OK222) assert.strictEqual(l1.find(r => r.n === n).status, 'ok', 'step ' + n);
  const bad = rows.filter(r => r.status === 'diff' || r.status === 'error' || r.status === 'no-post' ||
    (r.status === 'stopped' && (MINE.has(r.at) || r.at === '0069de10')));
  assert.deepStrictEqual(bad.map(line), []);
  const by = {};
  for (const r of rows) if (r.status !== 'ok') by[r.at] = (by[r.at] || 0) + 1;
  console.log(JSON.stringify(by));
});

// ---- the recorded calls (w2slr_cases.py) ------------------------------------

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

// one replay of the day's records up to each case's step
function caseSet(save) {
  const DIR = path.join(W2S.STEPS_DIR, save);
  const CDIR = path.join(ROOT, 'copy', 'game-oracle', 'w2slr', save);
  const skip = !has(save) ? 'no ' + DIR : !fs.existsSync(path.join(CDIR, 'index.json')) && 'no ' + CDIR;
  const bases = new Map();
  let cur = null, upto = -1, files = null, idx = null;
  const index = () => idx || (idx = JSON.parse(fs.readFileSync(path.join(CDIR, 'index.json'), 'utf8')));
  function baseState(k) {
    if (bases.has(k)) return bases.get(k);
    if (!cur) cur = GS.emptyState();
    if (!files) files = fs.readdirSync(DIR).filter(x => /^\d{4}\.cmgs$/.test(x)).sort();
    for (let i = upto + 1; i <= k; i++) GS.applyRecord(cur, read(path.join(DIR, files[i])));
    upto = k;
    bases.set(k, cloneState(cur));
    return bases.get(k);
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
  const g = meta.regs;
  R.regs = { ebx: g.ebx >>> 0, esi: g.esi >>> 0, edi: g.edi >>> 0, ebp: g.ebp >>> 0, eax: g.eax >>> 0 };
  return { R, before };
}

// differences outside the stack (game-cmp.js, slack side against side)
function diffOf(want, got, eaxBad) {
  const r = compare(want, got, { limit: 4 });
  const same = GS.sameState(want, got).filter(x => x !== 'mem.stack' && x !== 'mem.teb');
  return { n: r.blocks_only_a + r.blocks_only_b + r.size_differs + r.live_bytes + r.slack_differs
    + r.dead_bytes_differ + r.data_bytes + same.length + (eaxBad ? 1 : 0), first: r.first, same };
}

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

const stopOf = e => {
  const m = /0x([0-9a-f]{8}) not ported/.exec(String(e && e.message));
  return m ? m[1] : null;
};

// A working copy of a step's base state for one 0069de10 call: records
// that are deltas from the base (the call's and each frontier call's pre)
// are applied after the bytes, sizes and overlay the previous ones changed
// are put back to the base; a post record (a delta from its pre) on top.
// Saves copying the whole state for each of the hundreds of frontier calls.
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
// else the full comparison for the report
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

// Known differences (docs/game-day.md, W2-SLR), counted apart and logged:
// - 00609ae0 (under a player's vf 0x16c, 00769e90) copies 3 dead stack
//   bytes into each entry of its table at 00d516e0; the original's bytes
//   there were left by the frames of the callees before it, which ports
//   do not reproduce (no return addresses are written). Only when every
//   difference shown is one of those bytes and none is hidden.
// - 00678490 on its "no role" path returns ax = the word with the high
//   half of the vf 0x1c it called last; that port (not this file's) gives
//   0 for the high half where the original leaves its vftable's.
const KNOWN = [];
const deadTable = d => d.same.length === 0 && d.first.length > 0 && d.n === d.first.length
  && d.first.every(x => /^\.data 0x00d516e[1-3]|^\.data 0x00d516e[9a-b]|^\.data 0x00d516f[1-3]|^\.data 0x00d516f[9a-b]/.test(x));

// one recorded 0069de10 call: run to the port's stop with the frontier spliced
function runCall(cs, name, plant) {
  const c = cs.index().calls[name];
  const base = cs.baseState(c.step);
  const wk = work(base);
  const pre = read(path.join(cs.CDIR, name + '-pre.cmgs'));
  wk.put(pre);
  const st = Object.assign({}, wk.W, { files: new Map(base.files), finds: base.finds, vfs: base.vfs });
  const meta = st.meta;
  const { R } = runtime(st);
  const bad = [];
  let next = 0;
  const fr = c.frontier;
  // 0069de10's frame: S = ((E-4) & ~7) - 0x1f98 up to its arguments
  const E = u32(meta.esp - 4);
  const S = u32(((E - 4) & ~7) - 0x1f98);
  for (const fn of new Set(fr.map(x => x.fn))) {
    R.ports.set(parseInt(fn, 16), (R2) => {
      const x = fr[next++];
      if (!x || x.fn !== fn) throw new Error(`${name}: call ${next - 1} is ${fn}, the original's is ${x && x.fn}`);
      wk.reset();
      wk.put(read(path.join(cs.CDIR, x.name + '-pre.cmgs')));
      const d = diffFast(wk.W, R2, false);
      if (d.n && deadTable(d)) KNOWN.push(`${x.name}: dead bytes ${JSON.stringify(d.first)}`);
      else if (d.n) bad.push(`${x.name}: ${d.n} differences at entry ${JSON.stringify(d.first)} ${JSON.stringify(d.same)}`);
      // the frame and the arguments pushed for the call
      const sd = stackDiff(wk.W, R2, Math.min(S, u32(R2.sp + 4)), u32(E + 0x14));
      if (sd.length) bad.push(`${x.name}: frame bytes differ at entry at ${sd.join(' ')}`);
      wk.put(read(path.join(cs.CDIR, x.name + '-post.cmgs')));
      loadInto(R2, wk.W, R2.sp);
      // what it wrote into 0069de10's frame (00727600's result arrays)
      const g = wk.W.regions.stack;
      for (let a = S; a < u32(E + 0x14); a++) R2.m.w8(a, g.buf[a - g.lo]);
      return wk.W.meta.eax >>> 0;
    });
  }
  if (plant) plant(R);
  R.firstHalf = true;                  // the rest: src/test/game-day-slt.test.js
  let eax = null, stop = null;
  try { eax = withRegs(R, regsOf(meta), () => R.call(0x0069de10, meta.ecx >>> 0, ...meta.args.slice(0, 4))); } catch (e) {
    if (process.env.SLR_DEBUG && !/0069f919/.test(String(e.message))) console.log(name, e.stack.split('\n').slice(0, 8).join('\n'));
    stop = stopOf(e);
    if (!stop) throw e;
  }
  if (stop !== c.stop) bad.push(`${name}: stopped at ${stop}, the original's stop ${c.stop}`);
  wk.reset();
  wk.put(pre);
  let d;
  if (c.stop) {
    wk.put(read(path.join(cs.CDIR, name + '-stop.cmgs')));
    d = diffFast(wk.W, R, false);
    if (stop === c.stop) {
      const sd = stackDiff(wk.W, R, S, u32(E + 0x14));
      if (sd.length) bad.push(`${name}: frame bytes differ at ${sd.join(' ')}`);
    }
  } else {
    wk.put(read(path.join(cs.CDIR, name + '-post.cmgs')));
    d = diffFast(wk.W, R, eax === null || (eax >>> 0) !== (c.eax >>> 0));
  }
  if (d.n && deadTable(d)) KNOWN.push(`${name}: dead bytes ${JSON.stringify(d.first)}`);
  else if (d.n) bad.push(`${name}: ${d.n} differences ${JSON.stringify(d.first)} ${JSON.stringify(d.same)}`);
  return { bad, stop, next, of: fr.length };
}

// one recorded call of a small function (eax in full); one working copy
// per step
const works = new Map();
function runCase(cs, name, plant) {
  const c = cs.index().cases[name];
  const key = cs.save + '/' + c.step;
  if (!works.has(key)) { works.clear(); works.set(key, work(cs.baseState(c.step))); }
  const wk = works.get(key);
  wk.reset();
  wk.put(read(path.join(cs.CDIR, name + '-pre.cmgs')));
  const base = cs.baseState(c.step);
  const st = Object.assign({}, wk.W, { files: new Map(base.files), finds: base.finds, vfs: base.vfs });
  const meta = st.meta;
  const { R } = runtime(st);
  if (plant) plant(R);
  const fn = parseInt(c.fn, 16);
  let eax;
  try { eax = withRegs(R, regsOf(meta), () => R.call(fn, meta.ecx >>> 0, ...meta.args.slice(0, SLR.SPEC[fn].args))); } catch (e) {
    const s2 = stopOf(e);
    if (s2) return { stopped: s2, diffs: 1 };
    throw e;
  }
  wk.put(read(path.join(cs.CDIR, name + '-post.cmgs')));
  const d = diffFast(wk.W, R, (eax >>> 0) !== (wk.W.meta.eax >>> 0));
  return { diffs: d.n, first: d.first, same: d.same, eax: eax >>> 0, want: wk.W.meta.eax >>> 0 };
}

const SAVES = ['222', '222-d226', '222-d231'].map(caseSet);

for (const cs of SAVES) {
  test(`${cs.save}: each recorded 0069de10 call reaches the port's stop with 0 differences`, { skip: cs.skip }, () => {
    const names = Object.keys(cs.index().calls);
    assert.ok(names.length > 0);
    const bad = [];
    const stops = {};
    for (const name of names) {
      const r = runCall(cs, name);
      stops[r.stop] = (stops[r.stop] || 0) + 1;
      if (r.next !== r.of && !r.bad.length) bad.push(`${name}: ${r.next} of ${r.of} spliced calls made`);
      bad.push(...r.bad);
    }
    console.log(cs.save, JSON.stringify(stops));
    console.log(cs.save, 'known', JSON.stringify(KNOWN.splice(0)));
    assert.deepStrictEqual(bad, []);
  });

  test(`${cs.save}: each recorded call of the small functions gives 0 differences`, { skip: cs.skip }, () => {
    const names = Object.keys(cs.index().cases);
    const bad = [];
    const seen = {};
    for (const name of names) {
      const r = runCase(cs, name);
      const fn = cs.index().cases[name].fn;
      seen[fn] = (seen[fn] || 0) + 1;
      if (r.diffs === 1 && fn === '00678490' && !r.first.length && !r.same.length && ((r.eax ^ r.want) & 0xffff) === 0) {
        KNOWN.push(`${name}: eax ${hx(r.eax)} want ${hx(r.want)}`);
        continue;
      }
      if (r.diffs) bad.push(`${name}: ${r.stopped || ''} ${r.diffs} ${JSON.stringify(r.first)} ${JSON.stringify(r.same)} eax ${hx(r.eax || 0)} want ${hx(r.want || 0)}`);
    }
    console.log(cs.save, JSON.stringify(seen));
    console.log(cs.save, 'known', JSON.stringify(KNOWN.splice(0)));
    assert.deepStrictEqual(bad, []);
  });
}

// the branch labels of game-day-slr.js the recorded calls reached (and
// those they did not: listed in the docs section as untested)
test('the branch labels reached by the recorded calls', { skip: SAVES[0].skip }, () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'game', 'game-day-slr.js'), 'utf8');
  const all = [...new Set([...src.matchAll(/h\('([^']+)'\)/g)].map(x => x[1]))];
  console.log('hit', JSON.stringify(all.filter(k => SLR.HIT.has(k))));
  console.log('not hit', JSON.stringify(all.filter(k => !SLR.HIT.has(k))));
  assert.ok(SLR.HIT.size > 0);
});

// ---- reverse checks ------------------------------------------------------------

function variant(from, to) {
  const file = path.join(__dirname, '..', 'game', 'game-day-slr.js');
  const src = fs.readFileSync(file, 'utf8');
  assert.ok(src.includes(from), from);
  const mod = { exports: {} };
  new Function('module', 'require', src.replace(from, to)).call({}, mod, p => require(path.join(path.dirname(file), p)));
  return mod.exports.PORTS;
}
const plantAll = Pt => R => { for (const [a, f] of Object.entries(Pt)) R.ports.set(Number(a), f); };

const PLANTS = [
  // the flag +0x17 (in a transfer window) inverted
  ['wb(0x17, f);', 'wb(0x17, f ^ 1);'],
  // a kind-4 entry's id put one word off
  ["m.w16(u32(S + arr + 2 * i16(d(cnt))), m.u16(u32(e + 2)));", "m.w16(u32(S + arr + 2 * i16(d(cnt)) + 2), m.u16(u32(e + 2)));"],
  // the people of other clubs not counted
  ['wd(0x28, u32(n + 1));', 'wd(0x28, n);'],
  // the person's levels: 6000 read as 6001
  ['if (v >= 0x1770)', 'if (v >= 0x1771)'],
  // 00678210: the flags for a board above the limit one off
  ['if (idx === 4 ? v !== 0x14 : v <= lim) return edi;', 'if (idx === 4 ? v !== 0x14 : v <= lim) return u32(edi + 1);'],
  // the search's start index one more
  ['const st = ((edi - 0xb) | 0) < 0 ? 0 : u32(edi - 0xb);', 'const st = ((edi - 0xb) | 0) < 0 ? 1 : u32(edi - 0xa);'],
  // 00752bd0 one entry short
  ['if (!(i16(esi) < i16(di))) break;', 'if (!(i16(esi) + 1 < i16(di))) break;'],
  // a kind-2/3 entry's mark 3 given as 2
  ["if (!(e8 > lim)) { h('de10:mark-3'); v = 3; }", "if (!(e8 > lim)) { h('de10:mark-3'); v = 2; }"],
  // a kind-4 entry's distance one less
  ['let ecx = u32(m.u32(u32(S + 0xd90 + 4 * esi)) - eax);', 'let ecx = u32(m.u32(u32(S + 0xd90 + 4 * esi)) - eax - 1);'],
  // a kind-5 entry's marks 5 and 6 swapped
  ['const v = (m.u32(u32(S + 0xd90 + 4 * esi)) | 0) > (v5 | 0) ? 5 : 6;', 'const v = (m.u32(u32(S + 0xd90 + 4 * esi)) | 0) > (v5 | 0) ? 6 : 5;'],
  // 0076b650's answer inverted
  ['return ebp !== 0 && ecx !== 0 ? 1 : 0;', 'return ebp !== 0 && ecx !== 0 ? 0 : 1;'],
  // 00769e90 without its 00609ae0 (the player's values not brought up to date)
  ['const eax = u32(C(R, E - 0xc, { esi: t }, 0x00609ae0, t, 1));', 'const eax = 0;'],
];

test('planted faults on the recorded paths are reported; the unplanted code reports nothing', { skip: SAVES[0].skip }, () => {
  const cs = SAVES[0];
  const names = Object.keys(cs.index().calls);
  const reported = Pt => names.some(n => {
    try { return runCall(cs, n, plantAll(Pt)).bad.length > 0; } catch (e) { return true; }
  });
  const missed = PLANTS.filter(([from, to]) => !reported(variant(from, to))).map(x => x[1]);
  console.log('plants not reported', JSON.stringify(missed));
  assert.deepStrictEqual(missed, []);
  assert.ok(!reported(SLR.PORTS), 'unplanted');
});
