// W2-SRC: the search 00727600 and the small functions under it
// (src/game/game-day-src.js; docs/game-day.md, W2-SRC) against the original:
//  - each outermost call of 00727600 recorded by
//    tools/game-oracle/w2src_cases.py (the SHORTLIST L2 steps that reach it
//    on 222, 222-d226, 222-d231) runs as ported with the valuation 006861d0
//    (and any other unported callee) spliced from the record. At each
//    spliced entry: the same function, esp, ecx and pushed words, the stack
//    from there up to the outer call's arguments, the result arrays, the
//    counters, and every byte outside the stack written since the last
//    entry or return; at the sampled entries the whole heap, .data and
//    allocator too. At the return: everything (heap, .data, allocator,
//    counters, slack, eax in full) and the stack from the frame up;
//  - the calls of the small functions recorded there: 0 differences;
//  - the SHORTLIST steps: no differences or errors, none stops at a port
//    of this file;
//  - faults planted on the paths the recorded calls take are reported.
// All of it takes about 4 minutes (no sampling; SRC_MAX=n: at most n outer
// calls of 00727600 per save). Heavy: run it alone through heavy.sh.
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
const SRCM = require('../game/game-day-src.js');
const { withRegs } = require('../game/game-rules-base.js');
const regsOf = meta => (meta.regs ? { eax: meta.regs.eax, ebx: meta.regs.ebx, ebp: meta.regs.ebp, esi: meta.regs.esi, edi: meta.regs.edi } : {});

const u32 = v => v >>> 0;
const hx = a => (+a).toString(16).padStart(8, '0');
const MINE = new Set(Object.keys(SRCM.PORTS).map(hx));
const line = r => `${r.call}/${r.callee} @${r.n}: ${r.status} ${r.at || ''} ${r.error || r.diffs || ''}`;
const has = s => fs.existsSync(path.join(W2S.STEPS_DIR, s, 'index.json'));
// a sample of the recorded outer calls per save (0: all)
const MAXCALLS = +(process.env.SRC_MAX || 0);

test('game-day-src.js: every port has a SPEC entry', () => {
  assert.deepStrictEqual(Object.keys(SRCM.PORTS).filter(a => !SRCM.SPEC[a]), []);
});

// ---- the recorded calls (w2src_cases.py) ------------------------------------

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
  const CDIR = path.join(ROOT, 'copy', 'game-oracle', 'w2src', save);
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
    works.clear();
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
  for (const [a, f] of Object.entries(SRCM.PORTS)) R.ports.set(Number(a), f);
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
const works = new Map();
function workFor(cs, step) {
  const key = cs.save + '/' + step;
  const base = cs.baseState(step);
  if (!works.has(key)) { works.clear(); works.set(key, work(base)); }
  return works.get(key);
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

// the bytes of [lo, hi) of the stack that differ from a record's
function stackDiff(want, R, lo, hi) {
  const g = want.regions.stack;
  const out = [];
  hi = Math.min(hi, g.lo + g.len);
  for (let a = lo; a < hi; a++) {
    if (R.m.u8(a) !== g.buf[a - g.lo]) { out.push(hx(a)); if (out.length >= 4) break; }
  }
  return out;
}
// the bytes at a that differ from hex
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
  env.tick = st.tick; env.rand = st.rand;
}

const stopOf = e => {
  const m = /0x([0-9a-f]{8}) not ported|Unported[^0-9a-f]*([0-9a-f]{8})/i.exec(String(e && e.message));
  return m ? (m[1] || m[2]) : String(e && e.message).slice(0, 160);
};

// one recorded outer call of 00727600, the FRONT calls spliced
function runCall(cs, name, plant) {
  const c = cs.index().calls[name];
  const wk = workFor(cs, c.step);
  const base = cs.baseState(c.step);
  wk.reset();
  const pre = read(path.join(cs.CDIR, name + '-pre.cmgs'));
  wk.put(pre);
  const st = Object.assign({}, wk.W, { files: new Map(base.files), finds: base.finds, vfs: base.vfs });
  const meta = st.meta;
  const { R } = runtime(st);
  const log = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(cs.CDIR, name + '-calls.json.gz'))).toString());
  const bad = [];
  const E = u32(meta.esp - 4);
  const fid = name.slice(1);
  let next = 0, sampled = 0;
  for (const fn of new Set(log.filter(x => x.fn).map(x => x.fn))) {
    R.ports.set(parseInt(fn, 16), (R2, ecx) => {
      const j = next++;
      const x = log[2 * j], y = log[2 * j + 1];
      const m = R2.m, env = R2.env, sp = u32(R2.sp);
      const tag = `${name}#${j}`;
      if (!x || x.fn !== fn) throw new Error(`${tag}: the port calls ${fn}, the original ${x && x.fn}`);
      if (sp !== x.esp) bad.push(`${tag}: esp ${hx(sp)}, the original's ${hx(x.esp)}`);
      if (u32(ecx) !== u32(x.ecx)) bad.push(`${tag}: ecx ${hx(ecx)}, the original's ${hx(x.ecx)}`);
      for (let i = 0; i < x.args.length; i++) {
        if (m.u32(u32(sp + 4 + 4 * i)) !== u32(x.args[i])) { bad.push(`${tag}: word ${i} ${hx(m.u32(u32(sp + 4 + 4 * i)))}, the original's ${hx(x.args[i])}`); break; }
      }
      let d = hexDiff(m, sp + 4, x.stk);
      if (d.length) bad.push(`${tag}: frame bytes differ at entry at ${d.join(' ')}`);
      const args = c.args;
      if (x.a5) { d = hexDiff(m, args[5], x.a5); if (d.length) bad.push(`${tag}: a5 differs at ${d.join(' ')}`); }
      if (x.a15) { d = hexDiff(m, args[15], x.a15); if (d.length) bad.push(`${tag}: a15 differs at ${d.join(' ')}`); }
      for (const [a, hex] of x.w) { d = hexDiff(m, a, hex); if (d.length) { bad.push(`${tag}: written bytes differ at ${d.join(' ')}`); break; } }
      const cn = [env.tick, env.rand, m.brk, m.arena.live];
      for (let i = 0; i < 4; i++) if (cn[i] !== x.cnt[i]) { bad.push(`${tag}: counter ${i} ${cn[i]}, the original's ${x.cnt[i]}`); break; }
      if (x.sample) {
        sampled++;
        wk.reset();
        wk.put(read(path.join(cs.CDIR, `f${fid}-${j}-pre.cmgs`)));
        const df = diffFast(wk.W, R2, false);
        if (df.n) bad.push(`${tag}: ${df.n} differences at the sampled entry ${JSON.stringify(df.first)} ${JSON.stringify(df.same)}`);
      }
      // the return
      if (y.full) {
        wk.reset();
        wk.put(read(path.join(cs.CDIR, `f${fid}-${j}-post.cmgs`)));
        loadInto(R2, wk.W, sp);
      } else {
        for (const [a, hex] of y.w) hexPut(m, a, hex);
        env.tick = y.cnt[0]; env.rand = y.cnt[1];
      }
      hexPut(m, u32(sp - 0x400), y.dead);
      return u32(y.eax);
    });
  }
  if (plant) plant(R);
  let eax = null, stop = null;
  try { eax = withRegs(R, regsOf(meta), () => R.call(0x00727600, meta.ecx >>> 0, ...meta.args.slice(0, 18))); } catch (e) {
    stop = stopOf(e);
    if (process.env.SRC_DEBUG) console.log(name, e.stack.split('\n').slice(0, 8).join('\n'));
  }
  if (stop) { bad.push(`${name}: stopped: ${stop}`); return { bad, next, of: log.length / 2, sampled }; }
  if (next !== log.length / 2) bad.push(`${name}: ${next} of ${log.length / 2} spliced calls made`);
  wk.reset();
  wk.put(pre);
  wk.put(read(path.join(cs.CDIR, name + '-post.cmgs')));
  const df = diffFast(wk.W, R, (eax >>> 0) !== (c.eax >>> 0));
  if (df.n) bad.push(`${name}: ${df.n} differences at the return ${JSON.stringify(df.first)} ${JSON.stringify(df.same)} eax ${hx(eax)} want ${hx(c.eax)}`);
  // the frame (B = E - 0x39c) up to the caller's frame (0069de10's, 0x2000)
  const sd = stackDiff(wk.W, R, u32(E - 0x39c), u32(E + 0x2000));
  if (sd.length) bad.push(`${name}: stack bytes differ at the return at ${sd.join(' ')}`);
  return { bad, next, of: log.length / 2, sampled };
}

// one recorded call of a small function (eax in full)
function runCase(cs, name, plant) {
  const c = cs.index().cases[name];
  const wk = workFor(cs, c.step);
  wk.reset();
  wk.put(read(path.join(cs.CDIR, name + '-pre.cmgs')));
  const base = cs.baseState(c.step);
  const st = Object.assign({}, wk.W, { files: new Map(base.files), finds: base.finds, vfs: base.vfs });
  const meta = st.meta;
  const { R } = runtime(st);
  if (plant) plant(R);
  const fn = parseInt(c.fn, 16);
  let eax;
  try { eax = withRegs(R, regsOf(meta), () => R.call(fn, meta.ecx >>> 0, ...meta.args.slice(0, SRCM.SPEC[fn].args))); } catch (e) {
    return { stopped: stopOf(e), diffs: 1, first: [], same: [] };
  }
  wk.put(read(path.join(cs.CDIR, name + '-post.cmgs')));
  const d = diffFast(wk.W, R, (eax >>> 0) !== (wk.W.meta.eax >>> 0));
  return { diffs: d.n, first: d.first, same: d.same, eax: eax >>> 0, want: wk.W.meta.eax >>> 0 };
}

const SAVES = ['222', '222-d226', '222-d231'].map(caseSet);
const callNames = cs => {
  const all = Object.keys(cs.index().calls);
  if (!MAXCALLS || all.length <= MAXCALLS) return all;
  const step = all.length / MAXCALLS;
  return Array.from({ length: MAXCALLS }, (_, i) => all[Math.floor(i * step)]);
};

for (const cs of SAVES) {
  test(`${cs.save}: each recorded call of 00727600 gives 0 differences (spliced callees)`, { skip: cs.skip }, () => {
    const names = callNames(cs);
    assert.ok(names.length > 0);
    const bad = [];
    let nf = 0, ns = 0;
    for (const name of names) {
      const r = runCall(cs, name);
      nf += r.next; ns += r.sampled;
      bad.push(...r.bad.slice(0, 5));
    }
    console.log(cs.save, '00727600 calls', names.length, 'spliced', nf, 'sampled entries', ns, 'bad', bad.length);
    assert.deepStrictEqual(bad.slice(0, 30), []);
  });

  test(`${cs.save}: each recorded call of the small functions gives 0 differences`, { skip: cs.skip }, () => {
    const cases = cs.index().cases;
    const bad = [];
    const seen = {};
    for (const name of Object.keys(cases)) {
      const r = runCase(cs, name);
      seen[cases[name].fn] = (seen[cases[name].fn] || 0) + 1;
      if (r.diffs) bad.push(`${name}: ${r.stopped || ''} ${r.diffs} ${JSON.stringify(r.first)} ${JSON.stringify(r.same)} eax ${hx(r.eax || 0)} want ${hx(r.want || 0)}`);
    }
    console.log(cs.save, JSON.stringify(seen), 'vcalls', JSON.stringify(cs.index().vcalls));
    assert.deepStrictEqual(bad, []);
  });
}

// the branch labels reached by the recorded calls (the others are listed in
// the docs section as untested)
test('the branch labels reached by the recorded calls', { skip: SAVES[0].skip }, () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'game', 'game-day-src.js'), 'utf8');
  const all = [...new Set([...src.matchAll(/h\('([^']+)'\)/g)].map(x => x[1]))];
  console.log('hit', JSON.stringify(all.filter(k => SRCM.HIT.has(k))));
  console.log('not hit (fixed labels)', JSON.stringify(all.filter(k => !SRCM.HIT.has(k))));
  assert.ok(SRCM.HIT.size > 0);
});

// ---- the steps ---------------------------------------------------------------

for (const save of ['222', '222-d226', '222-d231']) {
  test(`${save}: SHORTLIST steps: no differences or errors, none stops at a port of this file`,
    { skip: (!has(save) && 'no ' + save) || (process.env.SRC_NO_STEPS && 'SRC_NO_STEPS') }, () => {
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
  const file = path.join(__dirname, '..', 'game', 'game-day-src.js');
  const src = fs.readFileSync(file, 'utf8');
  assert.strictEqual(src.split(from).length, 2, `once in the source: ${from}`);
  const mod = { exports: {} };
  new Function('module', 'require', src.replace(from, to)).call({}, mod, p => require(path.join(path.dirname(file), p)));
  return mod.exports.PORTS;
}
const plantAll = Pt => R => { for (const [a, f] of Object.entries(Pt)) R.ports.set(Number(a), f); };

const PLANTS = [
  // the size of the slots' words one too many
  ['alloc(n * 2)', 'alloc(n * 2 + 2)'],
  // a holder whose value is higher by up to 1e6 still gives way
  ['if ((v2 | 0) >= (d(0x58) | 0)) take = false;', 'if ((v2 | 0) > (d(0x58) | 0) + 1e6) take = false;'],
  // the best value of a person's slots not kept
  ["wd(0x28, d(0x24)); wd(0x2c, d(0x58)); }", "wd(0x28, d(0x24)); }"],
  // the test of who fits (vf 0x84 against 0x14) inverted
  ['drop = (eax & 0xff) === 0x14;', 'drop = (eax & 0xff) !== 0x14;'],
  // each slot takes the person with the lowest value
  ['if (d(0x28) === 0 || (v | 0) > (d(0x2c) | 0)) {', 'if (d(0x28) === 0 || (v | 0) < (d(0x2c) | 0)) {'],
  // a person in two slots counted from three on
  ["if (i8(eax) > 1) { h('7600:more-twice');", "if (i8(eax) > 2) { h('7600:more-twice');"],
  // the other person of a slot taken even when already placed
  ['take = (eax & 0xff) === 0; }', 'take = true; }'],
  // the slot that loses most is given up instead of the one that loses least
  ['(u32(eax - d(0x2c)) | 0) < (d(0x64) | 0)', '(u32(eax - d(0x2c)) | 0) > (d(0x64) | 0)'],
  // the value of the person moved in not stored
  ['if (eax !== 0) m.w32(u32(esi + eax), d(0x2c));', ''],
  // the recursive call's result array one slot off
  ['u32(ebx + 4 * esi), flags', 'u32(ebx + 4 * esi + 4), flags'],
  // the recursive call without its last flag
  ['eax, 0, 1];', 'eax, 0, 0];'],
  // the people placed by the recursive call marked with 2
  ["h('7600:rec-mark'); set(1, ecx);", "h('7600:rec-mark'); set(2, ecx);"],
  // a slot past the first count trades when the value is lower
  ['swap = !((d(0x60) | 0) >= (vki | 0));', 'swap = (d(0x60) | 0) >= (vki | 0);'],
  // the sums of a trade compared the other way round
  ['swap = !((u32(vkk + ebx) | 0) >= (u32(d(0x64) + d(0x5c)) | 0));', 'swap = !((u32(vkk + ebx) | 0) <= (u32(d(0x64) + d(0x5c)) | 0));'],
  // the values not traded with the people
  ['m.w32(u32(eax + 4 * i), x2);', ''],
  // no second round after a trade
  ["if (b(0x13) === 0) break;\n", 'break;\n'],
  // the answer 2
  ['return lo16(eax, 1);', 'return lo16(eax, 2);'],
  // the array grown one short
  ['m.w16(u32(o + 0xc), cx);', 'm.w16(u32(o + 0xc), cx - 1);'],
  // the new bytes set to 1 (not clearing them at all is not seen: the
  // recorded blocks hold 0 there already)
  ['m.w8(u32(p + n0 + i), 0);', 'm.w8(u32(p + n0 + i), 1);'],
  // the array's count the index
  ['m.w16(u32(o + 8), (bp + 1) & 0xffff);', 'm.w16(u32(o + 8), bp & 0xffff);'],
  // the byte's address one more
  ['return u32(x + m.u32(u32(o + 4)));', 'return u32(x + 1 + m.u32(u32(o + 4)));'],
  // the byte zero-extended
  ['return lo(u32(x), m.u8(', 'return lo(0x100, m.u8('],
  // the destructor leaves the capacity
  ['m.w16(u32(o + 0xc), 0);', 'm.w16(u32(o + 0xc), 1);'],
];

test('planted faults on the recorded paths are reported; the unplanted code reports nothing', { skip: SAVES.some(cs => cs.skip) && 'no samples' }, () => {
  // the smallest sample first; a plant counts as reported at its first difference
  const order = [SAVES[2], SAVES[0], SAVES[1]];
  const reported = Pt => order.some(cs => {
    if (Object.keys(cs.index().cases).some(n => runCase(cs, n, plantAll(Pt)).diffs > 0)) return true;
    return callNames(cs).some(n => { try { return runCall(cs, n, plantAll(Pt)).bad.length > 0; } catch (e) { return true; } });
  });
  const missed = PLANTS.filter(([from, to]) => !reported(variant(from, to))).map(x => `${x[0]} -> ${x[1]}`);
  console.log('plants not reported', JSON.stringify(missed));
  assert.deepStrictEqual(missed, []);
  assert.ok(!reported(SRCM.PORTS), 'unplanted');
});
