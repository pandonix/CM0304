// W2-SCO: a club's score for a person 0068b4b0 and the small functions
// under it (src/game/game-day-sco.js; docs/game-day.md, W2-SCO) against
// the original:
//  - each original call of 0068b4b0 recorded by
//    tools/game-oracle/w2sco_cases.py (under the SHORTLIST L2 steps of
//    222, 222-d226, 222-d231) runs as ported, 006861d0 (not ported) taken
//    from the record: 0 differences at each entry of 006861d0 (heap,
//    .data, the allocator, the counters, 0068b4b0's frame and the pushed
//    arguments) and at the return (the same, and eax in full);
//  - the calls of the small functions recorded there: the same;
//  - the SHORTLIST steps: no differences or errors, none stops at
//    0068b4b0 or a port of this file;
//  - faults planted on the paths the recorded calls take are reported.
// The default run takes a fixed sample of the calls (every branch label
// they reach, and every SAMPLE-th); SCO_FULL=1 takes all of them.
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
const SCO = require('../game/game-day-sco.js');
const { withRegs } = require('../game/game-rules-base.js');
const regsOf = meta => (meta.regs ? { eax: meta.regs.eax, ebx: meta.regs.ebx, ebp: meta.regs.ebp, esi: meta.regs.esi, edi: meta.regs.edi } : {});

const u32 = v => v >>> 0;
const hx = a => (+a).toString(16).padStart(8, '0');
const MINE = new Set(Object.keys(SCO.PORTS).map(hx));
const line = r => `${r.call}/${r.callee} @${r.n}: ${r.status} ${r.at || ''} ${r.error || r.diffs || ''}`;
const has = s => fs.existsSync(path.join(W2S.STEPS_DIR, s, 'index.json'));

const FULL = !!process.env.SCO_FULL;
const SAMPLE = 8;

test('game-day-sco.js: every port has a SPEC entry', () => {
  assert.deepStrictEqual(Object.keys(SCO.PORTS).filter(a => !SCO.SPEC[a]), []);
});

// ---- the recorded calls (w2sco_cases.py) ------------------------------------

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
  const CDIR = path.join(ROOT, 'copy', 'game-oracle', 'w2sco', save);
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
  for (const [a, f] of Object.entries(SCO.PORTS)) R.ports.set(Number(a), f);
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

// one recorded call (0068b4b0 or a small function): from its pre to its
// post, 006861d0 spliced; one working copy per step
const FRAME = 0xb0;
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
  const fn = rec.fn ? parseInt(rec.fn, 16) : 0x0068b4b0;
  const E = u32(meta.esp - 4), S = u32(E - FRAME);
  const bad = [];
  let next = 0;
  const fr = rec.frontier || [];
  R.ports.set(0x006861d0, R2 => {
    const x = fr[next++];
    if (!x) throw new Error(`${name}: call ${next} of 006861d0, the original makes ${fr.length}`);
    wk.reset();
    wk.put(read(path.join(cs.CDIR, x.name + '-pre.cmgs')));
    const d = diffFast(wk.W, R2, false);
    if (d.n) bad.push(`${x.name}: ${d.n} at entry ${JSON.stringify(d.first)} ${JSON.stringify(d.same)}`);
    if (u32(R2.sp + 4) !== wk.W.meta.esp) bad.push(`${x.name}: esp ${hx(R2.sp)} want ${hx(wk.W.meta.esp - 4)}`);
    const sd = stackDiff(wk.W, R2, u32(R2.sp + 4), u32(E + 0x18));
    if (sd.length) bad.push(`${x.name}: frame bytes differ at ${sd.map(a => 'S+' + (parseInt(a, 16) - S).toString(16)).join(' ')}`);
    wk.put(read(path.join(cs.CDIR, x.name + '-post.cmgs')));
    loadInto(R2, state(), R2.sp);
    return wk.W.meta.eax >>> 0;
  });
  if (plant) plant(R);
  let eax;
  try { eax = withRegs(R, regsOf(meta), () => R.call(fn, meta.ecx >>> 0, ...meta.args.slice(0, SCO.SPEC[fn].args))); } catch (e) {
    if (process.env.SCO_DEBUG) console.log(name, e.stack.split('\n').slice(0, 12).join('\n'));
    return { stopped: stopOf(e), diffs: 1, first: [], same: [], bad };
  }
  if (next !== fr.length) bad.push(`${name}: ${next} calls of 006861d0, the original makes ${fr.length}`);
  wk.reset();
  wk.put(read(path.join(cs.CDIR, name + '-pre.cmgs')));
  wk.put(read(path.join(cs.CDIR, name + '-post.cmgs')));
  const d = diffFast(wk.W, R, (eax >>> 0) !== (wk.W.meta.eax >>> 0));
  if (fn === 0x0068b4b0) {
    // the frame left behind, the argument slots and the saved registers
    const sd = stackDiff(wk.W, R, S, u32(E - 0xc)).concat(stackDiff(wk.W, R, u32(E + 4), u32(E + 0x18)));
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
  test(`${cs.save}: each recorded call of 0068b4b0 gives 0 differences (frame, eax in full)`, { skip: cs.skip }, () => {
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
    console.log(cs.save, '0068b4b0 calls', names.length, 'of', Object.keys(calls).length, 'with 006861d0', spliced, 'bad', bad.length);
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
  const src = fs.readFileSync(path.join(__dirname, '..', 'game', 'game-day-sco.js'), 'utf8');
  const all = [...new Set([...src.matchAll(/h\('([^']+)'\)/g)].map(x => x[1]))];
  console.log('hit', JSON.stringify([...SCO.HIT].sort()));
  console.log('not hit (fixed labels)', JSON.stringify(all.filter(k => !SCO.HIT.has(k))));
  assert.ok(SCO.HIT.size > 0);
});

// ---- the steps ---------------------------------------------------------------

for (const save of ['222', '222-d226', '222-d231']) {
  test(`${save}: SHORTLIST steps: no differences or errors, none stops at 0068b4b0 or a port of this file`,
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
  const file = path.join(__dirname, '..', 'game', 'game-day-sco.js');
  const src = fs.readFileSync(file, 'utf8');
  assert.ok(src.includes(from), from);
  const mod = { exports: {} };
  new Function('module', 'require', src.replace(from, to)).call({}, mod, p => require(path.join(path.dirname(file), p)));
  return mod.exports.PORTS;
}
const plantAll = Pt => R => { for (const [a, f] of Object.entries(Pt)) R.ports.set(Number(a), f); };

const PLANTS = [
  // the club's reputation: half of it taken as a third
  ['return u32(y + div(x, 2));', 'return u32(y + div(x, 3));'],
  // the fit: the current club's opinion (vf 0x1ac) not taken off
  ['setbl(bl() - d(0x6c));', 'setbl(bl());'],
  // the days left capped at 351 instead of 350 up to 18
  ['age <= 0x12 ? 0x15e', 'age <= 0x12 ? 0x15f'],
  // the fit's factor: 0.05 a step a little more
  ['f = K(0x00ab62b8) - st(0x1c, 6 - b(0x3e)) * K(0x00adb640);', 'f = K(0x00ab62b8) - st(0x1c, 6 - b(0x3e)) * K(0x00adb640) * 1.01;'],
  // the squad's need: 006861d0's value less the person's own
  ['edi = u32(edi - ftol(st(0x1c, eax) / f64(m, S + 0x94)));', 'edi = u32(edi + 1 - ftol(st(0x1c, eax) / f64(m, S + 0x94)));'],
  // the nations' levels: one above
  ['add(0x1d4c);', 'add(0x1d4d);'],
  // the clubs' bytes (00754400)
  ['add(Math.imul(i8(bl() - y), 0x3e8));', 'add(Math.imul(i8(y - bl()), 0x3e8));'],
  // no current club: a third of the three abilities taken as half
  ['edi = u32(div(edi, 3));\n        if (i16(cv(4)) > 0x64', 'edi = u32(div(edi, 2));\n        if (i16(cv(4)) > 0x64'],
  // the mood: 4000 and 1500 exchanged
  ['K(club !== cur ? 0x00bfde20 : 0x00bfde18)', 'K(club !== cur ? 0x00bfde18 : 0x00bfde20)'],
  // the contract's run
  ['div(Math.imul(run, run), 32)', 'div(Math.imul(run, run), 31)'],
  // the bond: 1500 taken as 1501
  ['wd(0x1c, 0x5dc);', 'wd(0x1c, 0x5dd);'],
  // another nation: 500 for a team with no group
  ["h('d0a1'); edi = u32(edi - 0x1f4);", "h('d0a1'); edi = u32(edi - 0x1f5);"],
  // the managers' levels: the last halves swapped
  ['- div(top1, 2) + div(top0, 2);', '+ div(top1, 2) - div(top0, 2);'],
  // the teams' upper managers: vf 0x174 off 40 taken off 41
  ['edi = u32(0x28 - i8(bv(0x174)));', 'edi = u32(0x29 - i8(bv(0x174)));'],
  // the club's manager: the limit 0xcb2 moved by 400
  ["else if (x < -0xcb2) {", "else if (x < -0xcb2 - 400) {"],
  // going abroad: 1750 / 2625
  ['!== edi ? 0xa41 : 0x6d6;', '!== edi ? 0xa42 : 0x6d7;'],
  // the room: 30000 less one
  ['const room = (0x7530 -', 'const room = (0x752f -'],
  // joined less than a year ago: a fifth of the square
  ['const q = div(Math.imul(y, y), 5);', 'const q = div(Math.imul(y, y), 6);'],
  // 006844a0: the age's factor 0.83 a little less
  ['const x = f64(m, 0x00bfdcf8) - cl * f64(m, 0x00bfdd00);', 'const x = f64(m, 0x00bfdcf8) - cl * f64(m, 0x00bfdd00) * 0.95;'],
  // 006844a0: the percentage for settling 5
  ['[[0x54, 0x10], [0x59, 0xb]]', '[[0x54, 0x10], [0x5a, 0xb]]'],
  // 00723440: the second nations not looked at
  ["if ((eax & 0xff) === 0) { h('3440:second-home'); return eax; }", ''],
  // 0075bb10: the same nation not counted as home
  ['const last = r => lo(r, t !== o ? 1 : 0);', 'const last = r => lo(r, 1);'],
  // 0078eaa0: kind 0 counted as 11
  ['k === 0 ? 0xa :', 'k === 0 ? 0xb :'],
  // 00769560: only bit 3 (in the recorded calls leaving bit 3 out gives
  // the same results, so that is not reported)
  ['& 9) !== 0 ? 1 : 0;\n  });\n  // 00769590', '& 8) !== 0 ? 1 : 0;\n  });\n  // 00769590'],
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
  assert.ok(!reported(SCO.PORTS), 'unplanted');
});
