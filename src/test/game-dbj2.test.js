// W1-J2: the leg-J2 steps of the rule-group load (src/game/
// game-rules-groups.js) against the original: each whole step from its
// snapshot to the next (G5), and the sampled call-level traces of the
// same steps with read checks.
//
// Fixtures (copy/, save-derived, not in git; tests skip without them):
//   copy/game-oracle/w1j2/<name>.trace  sampled call-level traces
//       (tools/game-oracle/w1j2_trace.py) and their read checks
//       (<name>.reads.json);
//   copy/game-oracle/steps/222  the step snapshots (w1a_steps.py).
// Set W1J2_ONLY=<name>[,<name>] to run some traces / steps only (one test
// process per trace keeps the memory down: see the hand-back notes).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const T = require('./game-trace.js');
const GS = require('../game/game-state.js');
const { compare } = require('../game/game-cmp.js');
// leg J4's link: leg J2's ports, then J3's and J4's (the load steps run
// them since W1-J4b instead of splicing them)
const { register } = require('./game-dbj4-link.js');
const { SPEC } = require('../game/game-rules-groups.js');

const ROOT = path.join(__dirname, '..', '..');
const STEPS = path.join(ROOT, 'copy', 'game-oracle', 'steps', '222');
const W1J2 = path.join(ROOT, 'copy', 'game-oracle', 'w1j2');
const ONLY = process.env.W1J2_ONLY ? new Set(process.env.W1J2_ONLY.split(',')) : null;

// the steps: name -> pre record number (save 222)
const J2_STEPS = { load: 121, body: 126, ctor: 129, setup1: 131, setup2: 133, setup3: 135, setup4: 137, setup5: 139, cfg: 141 };
const want = n => !ONLY || ONLY.has(n);
// not checked call by call (whole runs of the load: their whole steps
// below cover them)
const TRACE_SKIP = new Set([0x007b0e80, 0x007b0730]);
const PART = process.env.W1J2_PART || 'all';     // trace | step | all
// the thread block (fs:[0]: W1-J1's ports link their SEH frames there); a
// zeroed page in the traces, the snapshot's in the whole steps
const TEB = 0x0efe0000;
const addTeb = (R, st) => R.m.addSegment(TEB, st && st.regions.teb.len ? st.regions.teb.buf.slice(0, st.regions.teb.len) : new Uint8Array(0x1000));

for (const name of Object.keys(J2_STEPS).filter(want).filter(() => PART !== 'step')) {
  const file = path.join(W1J2, name + '.trace');
  test(`J2 ports equal the original at every recorded call of trace ${name}`, { skip: !fs.existsSync(file) && 'no ' + file }, () => {
    const { spec } = require('./game-dbj2-spec.js');
    // 007b0730 holds the manager in ebx at these calls (and in its frame, 0x18
    // above the call): what the setups under it save is copied (game-heap.md 48)
    if (spec[0x007a6990]) spec[0x007a6990].regs = e => ({ ebx: e.w[6] });
    const meta = JSON.parse(fs.readFileSync(file.replace(/\.trace$/, '.json'), 'utf8'));
    const rf = file.replace(/\.trace$/, '.reads.json');
    const reads = fs.existsSync(rf) ? JSON.parse(fs.readFileSync(rf, 'utf8')) : null;
    // One pass per call depth (a function seen at several depths gets a
    // pass of its own): a pass then holds one call's runtime at a time
    // instead of one per open nesting level, which keeps the process under
    // about 1 GB (all in one pass: 2.3 GB for setup1).
    const depths = new Map();
    for (const rec of T.records(file)) {
      const e = rec.header.meta;
      if (e.ev !== 'in' || !spec[parseInt(e.f, 16)] || TRACE_SKIP.has(parseInt(e.f, 16))) continue;
      const f = parseInt(e.f, 16);
      if (!depths.has(f)) depths.set(f, new Set());
      depths.get(f).add(e.depth);
    }
    const groups = new Map();
    for (const [f, ds] of depths) {
      const key = ds.size === 1 ? 'd' + [...ds][0] : 'f' + f;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(f);
    }
    const res = {};
    for (const only of groups.values()) Object.assign(res, T.check(file, spec, register, { reads, hook: addTeb, only }));
    const bad = Object.entries(res).filter(([, r]) => r.ok !== r.calls)
      .map(([a, r]) => `${(+a).toString(16)}: ${r.calls - r.ok}/${r.calls} ${JSON.stringify(r.bad.slice(0, 2))}`);
    assert.deepStrictEqual(bad, []);
    assert.deepStrictEqual(meta.rerun_differs, []);
    for (const [a, n] of Object.entries(meta.kept)) {
      if (spec[parseInt(a, 16)] && !TRACE_SKIP.has(parseInt(a, 16))) assert.strictEqual(res[parseInt(a, 16)] && res[parseInt(a, 16)].calls, n, a);
    }
    assert.ok(reads && Object.keys(reads).length > 0);
  });
}

const haveSteps = fs.existsSync(path.join(STEPS, 'index.json'));
const idx = haveSteps ? GS.stepIndex(STEPS).records : [];
let cache = null;              // [pre, state] of the last replay
function stateAt(k) {
  if (!cache || cache[0] !== k) cache = [k, GS.replaySteps(STEPS, k)];
  return cache[1];
}

// Calls of the load step (007b0e80) spliced from the original: each is
// replaced by the original's own effect. Since W1-J4b leg J3's 007d0dd0
// runs ported, and since W1-DS leg J4's 007aa150 and 007f9e00 too (run one
// after another, the original's dead stack carries bytes from one
// competition to the next, and 00806a10 copies one of them into each period
// entry: the shared leaf ports now write those frames, and the ports on the
// way pass the registers the original saves there; docs/game-heap.md 37).
// The runtime's state at the call is first compared with the call's pre
// snapshot (and ecx with the original's), then the call's post snapshot is
// loaded into the runtime (heap, allocator, data, files, and the stack below
// the call's esp: what the callee left there), and the original's eax is
// returned.
// No step splices any call now: 007aff50 (W1-J1's settings step) used to
// be spliced in load, its copies of dead-stack bytes (+5 / +0xb of the
// group records) holding other bytes than the original's; the text
// frames in game-db-link.js and the child entries' saved registers made
// it equal (docs/game-heap.md 37). The splice code stays for a later leg
// that needs it.
const SPLICED = new Set();
const SPLICE = [];
function loadInto(R, st) {
  const m = R.m, h = st.regions.heap;
  if (h.len > m.heap.bytes.length) throw new Error('splice: heap too small');
  m.heap.bytes.set(h.buf.subarray(0, h.len));
  m.heap.bytes.fill(0, h.len);
  m.arena.brk = st.brk;
  m.arena.sizes = new Map(st.sizes);
  m.arena.free = new Map([...st.free].map(([k, v]) => [k, v.slice()]));
  m.arena.live = st.live;
  m.arena.peak = Math.max(m.arena.peak, st.brk - 0x31000000);
  m.data.set(st.regions.data.buf.subarray(0, st.regions.data.len));
  const sg = st.regions.stack, seg = m.segments.find(x => x.base <= R.sp && R.sp < x.base + x.bytes.length);
  for (let a = Math.max(seg.base, sg.lo); a < R.sp; a++) seg.bytes[a - seg.base] = sg.buf[a - sg.lo];
  const env = R.env;
  env.tick = st.tick; env.rand = st.rand; env.tm = st.tm; env.nextFind = st.nextFind;
  env.files = new Map([...st.files].map(([k, o]) => [k, Object.assign({}, o, { data: o.data.slice() })]));
  env.finds = new Map([...st.finds].map(([k, v]) => [k, v.map(x => x.slice())]));
  env.vfs.overlay = new Map(st.vfs.overlay);
  env.vfs.deleted = new Set(st.vfs.deleted);
  env.vfs.dirs = new Set(st.vfs.dirs);
}
function splice(R, pre, out) {
  const cur = GS.replaySteps(STEPS, pre);
  let k = pre;
  const adv = to => { for (let i = k + 1; i <= to; i++) GS.applyRecord(cur, GS.decode(new Uint8Array(fs.readFileSync(path.join(STEPS, idx[i].file))))); k = to; };
  for (const a of SPLICE) {
    R.register({ [a]: (R2, ecx) => {
      const i = idx.findIndex((r, j) => j > k && r.kind === 'pre' && parseInt(r.callee, 16) === a);
      if (i < 0) throw new Error('splice: no recorded call of ' + a.toString(16));
      adv(i);
      const got = GS.stateOf(R2.m, R2.env, cur);
      const r = compare(cur, got);
      const bad = GS.sameState(cur, got).filter(x => x !== 'mem.stack' && x !== 'mem.teb');
      if (process.env.W1J2_DUMP && !r.equal) { const lo = parseInt(r.first[0], 16) & ~0xf; console.log('DUMP', [...Array(48).keys()].map(q => cur.regions.heap.buf[lo - 0x31000000 + q].toString(16)).join(' '), '\n GOT', [...Array(48).keys()].map(q => R2.m.u8(lo + q).toString(16)).join(' '), JSON.stringify(r.first.slice(0, 12))); }
      out.push({ rec: i, f: a.toString(16), equal: r.equal && bad.length === 0, ecx: (u32(ecx) === u32(cur.meta.ecx)), first: r.first && r.first.slice(0, 2), bad });
      adv(idx.findIndex(r2 => r2.kind === 'post' && r2.pre === i));
      loadInto(R2, cur);
      return cur.meta.eax;
    } });
  }
}
const u32 = v => v >>> 0;

// Steps whose original reads stack bytes below its entry esp that nothing in
// the step writes: the snapshot's bytes there are kept (not 0xcd). ctor:
// 007c3660 writes a blank record built in its frame, of which 006e5b70 /
// 007bc510 set only some fields; the rest is what the stack held (zeros on
// save 222) and ends up in the temporary file.
const KEEP_DEAD = new Set(['ctor', 'body', 'load']);
function runStep(name, plant, splices = []) {
  const pre = J2_STEPS[name];
  const post = idx.findIndex(r => r.kind === 'post' && r.pre === pre);
  const before = stateAt(pre);
  const meta = before.meta;
  const R = T.runtimeAt(before, meta.esp - 4, undefined, KEEP_DEAD.has(name));
  addTeb(R, before);
  register(R);
  const held = meta.regs;                     // the registers the caller holds
  if (held) R.regs = { ebx: held.ebx, ebp: held.ebp, esi: held.esi, edi: held.edi };
  if (SPLICED.has(name)) splice(R, pre, splices);
  if (plant) plant(R);
  const a = meta.args;
  const eax = R.call(parseInt(meta.callee, 16), meta.ecx, a[0], a[1], a[2], a[3]);
  const after = GS.replaySteps(STEPS, post);
  const got = GS.stateOf(R.m, R.env, after);
  return { R, eax, after, got, r: compare(after, got), splices };
}

for (const name of Object.keys(J2_STEPS).filter(want).filter(() => PART !== 'trace')) {
  test(`whole step ${name} (pre record ${J2_STEPS[name]}) from its snapshot gives the next snapshot`, { skip: !haveSteps && 'no ' + STEPS }, () => {
    const { eax, after, got, r, splices } = runStep(name);
    // every spliced call met the state the original had at that call
    assert.deepStrictEqual(splices.filter(x => !x.equal || !x.ecx), []);
    if (SPLICED.has(name)) assert.ok(splices.length > 0);
    assert.ok(r.equal, JSON.stringify(r.first.slice(0, 5)));
    // the return value in the width the callers use (game-rules-groups.js SPEC)
    const MASK = { u8: 0xff, u16: 0xffff, u32: 0xffffffff };
    const w = MASK[SPEC[parseInt(after.meta.callee, 16)].ret];
    assert.strictEqual((eax & w) >>> 0, (after.meta.eax & w) >>> 0, 'eax');
    assert.strictEqual(r.dead_bytes_differ, 0);
    const bad = GS.sameState(after, got).filter(x => x !== 'mem.stack' && x !== 'mem.teb');
    assert.deepStrictEqual(bad, []);
  });
}

// Reverse checks: a fault planted in a port makes the whole step differ.
const PLANTED = [];             // values a plant changed (must be nonzero)
const wrap = (R, addr, f) => { const g = R.port(addr); R.register({ [addr]: (R2, ...a) => f(g, R2, ...a) }); };
const PLANTS = {
  // load: the manager's own second competition (007ce3f0, id 0x1bf7a, as
  // for body below) built with n 1 instead of its own. (Until W1-DS: the
  // first competition built with its n one bit off, seen at the 007aa150
  // splice; run through, that fault takes the error-line path 00981500,
  // not ported, and the run stops instead of differing. Before W1-J4b: the
  // first selected group's level flag 0 at 007a6d40.)
  load: R => { wrap(R, 0x007bb480, (g, R2, t, id, ty, n) => { if (id === 0x1bf7a) { PLANTED.push(n); n = 1; } return g(R2, t, id, ty, n); }); },
  // body: the manager's own second competition (007ce3f0, id 0x1bf7a) built
  // with n 0 instead of -1. (First choice, 007b7bc0 answering 0 at its 3rd
  // call in 007d01d0, was not reported: that competition is not linked.)
  body: R => { wrap(R, 0x007bb480, (g, R2, t, id, ty, n) => g(R2, t, id, ty, id === 0x1bf7a ? 0 : n)); },
  // ctor: the record-size measure's second stream position one byte on
  ctor: R => { let n = 0; wrap(R, 0x00975490, (g, R2, s) => { const r = g(R2, s); return n++ === 1 ? (r + 1) >>> 0 : r; }); },
  // setup (wwclub): the group pointer left on the stack where 007d6d40 builds
  // the fixture-group record (three bytes of it are copied) one bit off
  setup3: R => { wrap(R, 0x007d6d40, (g, R2, ...a) => { const p = R2.sp - 0x38 + 1; R2.m.w8(p, R2.m.u8(p) ^ 1); return g(R2, ...a); }); },
  // setup (wc): the 5th competition's rule byte +0x6d one bit off
  setup1: R => { let n = 0; wrap(R, 0x007b4c20, (g, R2, t, k) => { if (n++ === 4) R2.m.w8(t + 0x6d, R2.m.u8(t + 0x6d) ^ 1); return g(R2, t, k); }); },
  // setup (inter): the 3rd append to the group's list writes the next slot
  setup2: R => { let n = 0; wrap(R, 0x00453180, (g, R2, a, p) => g(R2, a, n++ === 2 ? (p ^ 0x10) >>> 0 : p)); },
  // setup (eur): the competition counter 00d5546c not advanced once
  // setup (eur): the 2nd competition built with n one off
  setup4: R => { let k = 0; wrap(R, 0x007bb480, (g, R2, t, id, ty, n) => g(R2, t, id, ty, k++ === 1 ? (n ^ 1) >>> 0 : n)); },
  // setup (ita): the stage record lookup 008bbde0 copies the wrong word once
  setup5: R => { let n = 0; wrap(R, 0x008bbde0, (g, R2, t, id, w) => g(R2, t, id, n++ === 0 ? (w ^ 1) : w)); },
  // link pass: the 20th competition copy leaves byte +0x62 one bit off
  cfg: R => { let n = 0; wrap(R, 0x0072b110, (g, R2, d, s) => { g(R2, d, s); if (n++ === 20) R2.m.w8(d + 0x62, R2.m.u8(d + 0x62) ^ 1); }); },
};
for (const [name, plant] of Object.entries(PLANTS).filter(([n]) => want(n.split(' ')[0]) && PART !== 'trace')) {
  test(`reverse check: a fault planted in step ${name} is reported`, { skip: !haveSteps && 'no ' + STEPS }, () => {
    // reported by the final compare, or at a spliced call's pre snapshot
    // (a fault that changes the allocations can then make the run fail
    // after the splice: the mismatch must have been seen before that)
    const splices = [];
    PLANTED.length = 0;
    let r = null;
    try { ({ r } = runStep(name.split(' ')[0], plant, splices)); } catch (e) { if (!SPLICED.has(name)) throw e; }
    assert.ok((r && !r.equal) || splices.some(x => !x.equal));
    assert.ok(PLANTED.every(v => v !== 0), 'planted on a zero value');
  });
}
