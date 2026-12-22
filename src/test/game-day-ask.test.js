// W2-ASK: 00680150, the asking price (src/game/game-day-ask.js;
// docs/game-day.md, W2-ASK) against the original:
//  - each original call of 00680150 recorded by
//    tools/game-oracle/w2ask_cases.py (under the SHORTLIST steps of 222,
//    222-d226, 222-d231) runs as ported, and so does each recorded call of
//    its callers 0067a890, 00685e10, 00685080, 0067d2e0 (game-day-shn.js)
//    with 00680150 ported; the calls of functions nobody ported are taken
//    from the record: 0 differences at each entry of those (heap, .data,
//    the allocator, the counters, the stack from the pushed arguments up to
//    the call's own arguments) and at the return (the same, the whole
//    frame, and eax in full);
//  - the SHORTLIST steps: no differences or errors, none stops at a port of
//    this file;
//  - faults planted on the paths the recorded calls take are reported.
// The default run takes a fixed sample of the calls (every branch edge
// they reach, and every SAMPLE-th); ASK_FULL=1 takes all of them.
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
const SHN = require('../game/game-day-shn.js');
const ASK = require('../game/game-day-ask.js');
const { withRegs } = require('../game/game-rules-base.js');
const regsOf = meta => (meta.regs ? { eax: meta.regs.eax, ebx: meta.regs.ebx, ebp: meta.regs.ebp, esi: meta.regs.esi, edi: meta.regs.edi } : {});

const u32 = v => v >>> 0;
const hx = a => (+a).toString(16).padStart(8, '0');
const MINE = new Set(Object.keys(ASK.PORTS).map(hx));
const SPEC = Object.assign({}, SHN.SPEC, ASK.SPEC);
const line = r => `${r.call}/${r.callee} @${r.n}: ${r.status} ${r.at || ''} ${r.error || r.diffs || ''}`;
const has = s => fs.existsSync(path.join(W2S.STEPS_DIR, s, 'index.json'));

const FULL = !!process.env.ASK_FULL;
const SAMPLE = 8;

test('game-day-ask.js: every port has a SPEC entry', () => {
  assert.deepStrictEqual(Object.keys(ASK.PORTS).filter(a => !ASK.SPEC[a]), []);
});

// ---- the recorded calls (w2ask_cases.py) ------------------------------------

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
  const CDIR = path.join(ROOT, 'copy', 'game-oracle', 'w2ask', save);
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
  for (const [a, f] of Object.entries(SHN.PORTS)) R.ports.set(Number(a), f);
  for (const [a, f] of Object.entries(ASK.PORTS)) R.ports.set(Number(a), f);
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

// the bytes of each function's frame below its entry esp (locals and saved
// registers); 00685e10 aligns its frame (0x34 at most)
const FRAME = { '0067a890': 0x14, '006772e0': 0x18, '00755b70': 0xc, '00752ef0': 0x14, '00753920': 0x14, '007539a0': 0x14,
  '00753a20': 0x10, '0067d2e0': 0x9c, '0067a3e0': 8, '0066dec0': 8, '0078a680': 4, '0078a580': 0x14, '005e0410': 0,
  '0076ef50': 0x10, '0052a270': 8, '0052a180': 0x14, '0064a580': 4, '0056c070': 0xc, '0071e9d0': 0x18, '0064fd50': 0x40,
  '00685e10': 0x2c, '00685080': 0x28, '006a18f0': 0x64, '0067e410': 0x14,
  '007712b0': 0, '0074b440': 8, '006853c0': 0xc, '00435e90': 0, '00677060': 4, '0067aa90': 0x5c };
// ways out before all registers are saved: below, only return addresses of
// calls (00752f2a, 00752f42, 00752f5b, 00752f7b, 00752f93, 00752fac) lie
// spliced functions compared at entry only in their stack arguments and the
// stack bytes those point to (W2-ASK, docs/game-day.md 44)
const ARGS_ONLY = { '00777320': 5 };
const SHORT = { '00752ef0': [/^2ef0:named|^2f01/, 0xc] };

// one recorded call: from its pre to its post, the calls nobody ported
// spliced; one working copy per step. Every record is a change from the
// step's pre record.
const works = new Map();
const HITS = new Set();
function runOne(cs, name, rec, plant) {
  const key = cs.save + '/' + rec.step;
  if (!works.has(key)) { works.clear(); works.set(key, work(cs.baseState(rec.step))); }
  const wk = works.get(key);
  const base = cs.baseState(rec.step);
  const state = () => Object.assign({}, wk.W, { files: new Map(base.files), finds: base.finds, vfs: base.vfs });
  const load = f => { wk.reset(); wk.put(read(path.join(cs.CDIR, f + '.cmgs'))); };
  load(name + '-pre');
  const st = state();
  const meta = st.meta;
  const { R } = runtime(st);
  const fn = parseInt(rec.fn, 16);
  const nargs = SPEC[fn].args;
  const E = u32(meta.esp - 4), top = u32(E + 4 + 4 * nargs);
  const at = a => { const d = parseInt(a, 16) - E; return 'E' + (d < 0 ? '-' : '+') + Math.abs(d).toString(16); };
  const bad = [];
  let next = 0;
  // ASK_REAL=addr,...: those functions run as ported (not spliced)
  const REAL = new Set((process.env.ASK_REAL || '').split(',').filter(Boolean));
  const fr = rec.frontier.filter(x => !REAL.has(x.fn));
  // the entry esp of each call under way: the slot holds the original's
  // return address, which no port writes
  const open = [];
  const port0 = R.port.bind(R);
  R.port = addr => {
    const f = port0(addr);
    return (R2, ...a) => {
      open.push(u32(R2.sp)); openFn.push(addr);
      try { return f(R2, ...a); } finally { open.pop(); openFn.pop(); }
    };
  };
  // 00680150 aligns its frame to 8: the 4 bytes between A = (E-4) & ~7 and
  // its saved ebp at E-4 (when there are any) are never written by it. When
  // a caller recorded here made an earlier call whose return address landed
  // in that slot, the original's byte there is that return address, which
  // no port writes: such a slot (a code address in it) is not compared.
  const openFn = [];
  const deadPad = (W, a) => {
    for (let i = 0; i < open.length; i++) {
      if (openFn[i] !== 0x00680150) continue;
      const E2 = open[i], A2 = u32(u32(E2 - 4) & ~7);
      if (a >= A2 && a < u32(E2 - 4)) {
        const g = W.regions.stack, o = A2 - g.lo;
        const v = (g.buf[o] | g.buf[o + 1] << 8 | g.buf[o + 2] << 16 | g.buf[o + 3] << 24) >>> 0;
        return v >= 0x00401000 && v < 0x00a80000;
      }
    }
    return false;
  };
  for (const f of new Set(fr.map(x => x.fn))) {
    R.ports.set(parseInt(f, 16), (R2, ecx, ...a) => {
      const x = fr[next++];
      if (!x || x.fn !== f) throw new Error(`${name}: spliced call ${next} is of ${f}, the original's ${x && x.fn}`);
      if (x.light) {
        // recorded without its states: the bytes it wrote are put
        const got = [ecx, u32(R2.sp + 4), ...a].map(u32), want = [x.ecx, x.esp, ...x.args].map(u32);
        if (want.some((v, i) => v !== got[i])) bad.push(`${name}: spliced call ${next} of ${f}: ${got.map(hx)} want ${want.map(hx)}`);
        for (const [p, b] of x.wrote || []) Buffer.from(b, 'hex').forEach((v, i) => R2.m.w8(u32(p + i), v));
        return x.eax >>> 0;
      }
      load(x.name + '-pre');
      if (process.env.ASK_TRACE) { console.log('TRACE', x.name, [...ASK.HIT].join(' ')); ASK.HIT.clear(); }
      const d = diffFast(wk.W, R2, false);
      if (d.n) bad.push(`${x.name}: ${d.n} at entry ${JSON.stringify(d.first)} ${JSON.stringify(d.same)}`);
      if (d.n && process.env.ASK_DEBUG) {
        const a0 = u32(parseInt(d.first[0], 16) & ~3);
        const hp = wk.W.regions.heap;
        const wv = a => (hp.buf[a - hp.lo] | hp.buf[a - hp.lo + 1] << 8 | hp.buf[a - hp.lo + 2] << 16 | hp.buf[a - hp.lo + 3] << 24) >>> 0;
        console.log(x.name, 'entry diff', hx(a0), 'ours', hx(R2.m.u32(a0)), 'want', hx(wv(a0)), 'HIT', [...ASK.HIT].join(' '));
      }
      if (u32(R2.sp + 4) !== wk.W.meta.esp) bad.push(`${x.name}: esp ${hx(R2.sp)} want ${hx(wk.W.meta.esp - 4)}`);
      const sd = [];
      const from = u32(R2.sp + 4);
      if (ARGS_ONLY[f]) {
        // the callee reads only its arguments and what they point to on the
        // stack: compare those; the other stack bytes are not read
        // and are dead (some written by msvcr71's own frames, which no port has)
        const n = ARGS_ONLY[f];
        sd.push(...stackDiff(wk.W, R2, from, u32(from + 4 * n)));
        for (let j = 0; j < n; j++) {
          const p = R2.m.u32(u32(from + 4 * j));
          if (p >= from && p < top) sd.push(...stackDiff(wk.W, R2, p, u32(p + 0x10)));
        }
      } else
      for (let a = from, i = open.length - 1; a < top; i--) {
        const slot = i > 0 ? open[i - 1] : E;         // the next call out
        sd.push(...stackDiff(wk.W, R2, a, Math.min(slot, top)));
        a = slot + 4;
        if (i <= 0) { sd.push(...stackDiff(wk.W, R2, a, top)); break; }
      }
      for (let j = sd.length - 1; j >= 0; j--) if (deadPad(wk.W, parseInt(sd[j], 16))) sd.splice(j, 1);
      const g0 = wk.W.regions.stack, above = g0.buf.slice(from - g0.lo, top - g0.lo);
      if (sd.length) bad.push(`${x.name}: frame bytes differ at ${sd.map(at).join(' ')}`);
      if (sd.length && process.env.ASK_DEBUG) {
        const g = wk.W.regions.stack;
        console.log(x.name, 'E', hx(E), 'open', open.map(hx).join(' '), 'sp', hx(R2.sp));
        for (const a of sd) { const v = parseInt(a, 16); console.log(' ', a, 'E-' + (E - v).toString(16), 'ours', R2.m.u8(v).toString(16), 'want', g.buf[v - g.lo].toString(16)); }
        const show = a0 => { let o = ''; for (let a = a0; a < a0 + 32; a += 4) o += hx(R2.m.u32(a)) + '/' + hx((g.buf[a - g.lo] | g.buf[a - g.lo + 1] << 8 | g.buf[a - g.lo + 2] << 16 | g.buf[a - g.lo + 3] << 24) >>> 0) + ' '; return o; };
        console.log('  ours/want from', hx(u32(parseInt(sd[0], 16) - 16)), show(u32(parseInt(sd[0], 16) - 16)));
      }
      load(x.name + '-post');
      loadInto(R2, state(), R2.sp);
      // what it changed in its callers' locals
      const g1 = wk.W.regions.stack;
      above.forEach((v, i) => { const w = g1.buf[from - g1.lo + i]; if (w !== v) R2.m.w8(u32(from + i), w); });
      return wk.W.meta.eax >>> 0;
    });
  }
  if (plant) plant(R);
  for (const l of ASK.HIT) HITS.add(l);
  ASK.HIT.clear();
  let eax;
  try { eax = withRegs(R, regsOf(meta), () => R.call(fn, meta.ecx >>> 0, ...meta.args.slice(0, nargs))); } catch (e) {
    if (process.env.ASK_DEBUG) console.log(name, e.stack.split('\n').slice(0, 12).join('\n'));
    return { stopped: stopOf(e), diffs: 1, first: [], same: [], bad };
  }
  if (next !== fr.length) bad.push(`${name}: ${next} spliced calls, the original makes ${fr.length}`);
  load(name + '-post');
  const d = diffFast(wk.W, R, (eax >>> 0) !== (wk.W.meta.eax >>> 0));
  const short = SHORT[rec.fn];
  const depth = rec.fn === '00680150' ? u32(E - (((E - 4) & ~7) >>> 0) + 0xe8) : short && [...ASK.HIT].some(l => short[0].test(l)) ? short[1] : FRAME[rec.fn];
  const sd = stackDiff(wk.W, R, u32(E - depth), E).concat(stackDiff(wk.W, R, u32(E + 4), top));
  if (sd.length) bad.push(`${name}: frame bytes differ at ${sd.map(at).join(' ')}`);
  return { diffs: d.n + bad.length, first: d.first, same: d.same, eax: eax >>> 0, want: wk.W.meta.eax >>> 0, bad };
}

const SAVES = ['222', '222-d226', '222-d231'].map(caseSet);
const show = (name, r) => `${name}: ${r.stopped || ''} ${r.diffs} ${JSON.stringify(r.first)} ${JSON.stringify(r.same)} eax ${hx(r.eax || 0)} want ${hx(r.want || 0)} ${(r.bad || []).join('; ')}`;
// the fixed sample: the calls listed in the index as covering a new
// branch edge, and every SAMPLE-th of the others
const pickOf = all => Object.keys(all).filter((n, i) => FULL || all[n].cover || i % SAMPLE === 0);

for (const cs of SAVES) {
  test(`${cs.save}: each recorded call gives 0 differences (heap, .data, the frame, eax in full)`, { skip: cs.skip }, () => {
    const cases = cs.index().cases;
    const bad = [];
    const seen = {};
    let spliced = 0;
    for (const name of pickOf(cases).filter(n => !process.env.ASK_ONLY || n === process.env.ASK_ONLY)) {
      const r = runOne(cs, name, cases[name]);
      seen[cases[name].fn] = (seen[cases[name].fn] || 0) + 1;
      spliced += cases[name].frontier.length;
      if (r.diffs) bad.push(show(name, r));
    }
    console.log(cs.save, 'calls', JSON.stringify(seen), 'spliced', spliced, 'bad', bad.length);
    for (const b of bad) console.log('BAD', b.slice(0, 160));
    assert.deepStrictEqual(bad.slice(0, 20), []);
  });
}

// the branch labels the recorded calls reached (the others are listed in
// the docs section as untested)
test('the branch labels reached by the recorded calls', { skip: SAVES[0].skip }, () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'game', 'game-day-ask.js'), 'utf8');
  const all = [...new Set([...src.matchAll(/h\('([^']+)'\)/g)].map(x => x[1]))];
  for (const l of ASK.HIT) HITS.add(l);
  console.log('hit', JSON.stringify([...HITS].sort()));
  console.log('not hit (fixed labels)', JSON.stringify(all.filter(k => !HITS.has(k))));
  assert.ok(HITS.size > 0);
});

// ---- the steps ---------------------------------------------------------------

for (const save of ['222', '222-d226', '222-d231']) {
  test(`${save}: SHORTLIST steps: no differences or errors, none stops at a port of this file`,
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
  const file = path.join(__dirname, '..', 'game', 'game-day-ask.js');
  const src = fs.readFileSync(file, 'utf8');
  assert.ok(src.includes(from), from);
  const mod = { exports: {} };
  new Function('module', 'require', src.replace(from, to)).call({}, mod, p => require(path.join(path.dirname(file), p)));
  return mod.exports.PORTS;
}
const plantAll = Pt => R => { for (const [a, f] of Object.entries(Pt)) R.ports.set(Number(a), f); };

const PLANTS = [
  // 00681a56: the price from the club's figure and his value
  ['const p1 = ftol(d(0x4c) * g(0x60));', 'const p1 = ftol(d(0x4c) * g(0x60)) + 1;'],
  // 00681801..: the club figure's factor, the power-5 branch
  ['const b2 = z * z;', 'const b2 = z * z * z;'],
  // 00682fbb: how far the price is under his value
  ['wd(0x58, r.esi - r.edi);', 'wd(0x58, r.esi - r.edi + 1);'],
  // 00682fe0: three years off the age when vf 0x84 is 15 or more
  ['wb(0x3f, b(0x3f) + 0xfd);', 'wb(0x3f, b(0x3f) + 0xfc);'],
  // 00684378: half when vf 0x50 says so
  ["r.edi = u32(half2(r.edi)); }", "r.edi = u32(half2(r.edi) + 1); }"],
  // 00683457: under two years left, the divisor
  ['let z = K(0x00adb650) - d(0x5c) * K(0x00bfdc30);', 'let z = K(0x00adb650) - d(0x5c) * K(0x00bfdc30) * 1.01;'],
];

test('planted faults on the recorded paths are reported; the unplanted code reports nothing', { skip: SAVES.some(cs => cs.skip) && 'no samples' }, () => {
  // the smallest sample first; a plant counts as reported at its first difference
  const order = [SAVES[2], SAVES[0], SAVES[1]];
  // the first recorded call that reports it (save/name), or null
  const reported = Pt => {
    for (const cs of order) {
      const all = cs.index().cases;
      const n = Object.keys(all).find(n => runOne(cs, n, all[n], plantAll(Pt)).diffs > 0);
      if (n) return cs.save + '/' + n;
    }
    return null;
  };
  const by = PLANTS.map(([from, to]) => [to, reported(variant(from, to))]);
  for (const [to, at] of by) console.log('plant', JSON.stringify(to), 'reported by', at);
  const missed = by.filter(x => !x[1]).map(x => x[0]);
  console.log('plants not reported', JSON.stringify(missed));
  assert.deepStrictEqual(missed, []);
  assert.ok(!reported(ASK.PORTS), 'unplanted');
});
