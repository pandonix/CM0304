// W1-J4: the leg-J4 steps of the rule-group load (src/game/
// game-rules-files.js) against the original, on save 222: each whole step
// from its snapshot to the next (G5: every live block, the allocator, the
// files and eax), the sampled call-level traces of the steps with read
// checks, and a planted-fault reverse check per kind of step.
//
// The steps: 007b0730 calls 007aa150 once per competition (51 calls, pre
// records 147, 149, .., 247: c01 .. c51) and then 007f9e00 (pre record
// 249: mgr). Every step is replayed whole (W1-J4b: c01, c02, c03, c06 and
// c31 run leg-J3 functions, ported since, and two virtual reads of J4b).
//
// Fixtures (copy/, save-derived, not in git; tests skip without them):
//   copy/game-oracle/steps/222  the step snapshots (w1a_steps.py);
//   copy/game-oracle/w1j4/<name>.trace  sampled call-level traces
//       (tools/game-oracle/w1j4_trace.py) and their read checks
//       (<name>.reads.json).
// W1J4_ONLY=<name>[,<name>] runs some steps / traces only; W1J4_PART=
// step | trace | plant selects the kind of test.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const T = require('./game-trace.js');
const GS = require('../game/game-state.js');
const { compare } = require('../game/game-cmp.js');
const { register } = require('./game-dbj4-link.js');
const { SPEC } = require('../game/game-rules-files.js');

const ROOT = path.join(__dirname, '..', '..');
const STEPS = path.join(ROOT, 'copy', 'game-oracle', 'steps', '222');
const W1J4 = path.join(ROOT, 'copy', 'game-oracle', 'w1j4');
const ONLY = process.env.W1J4_ONLY ? new Set(process.env.W1J4_ONLY.split(',')) : null;
const PART = process.env.W1J4_PART || 'all';
const want = n => !ONLY || ONLY.has(n);

// the steps: name -> pre record number (save 222)
const J4_STEPS = {};
for (let i = 0; i < 51; i++) J4_STEPS['c' + String(i + 1).padStart(2, '0')] = 147 + 2 * i;
J4_STEPS.mgr = 249;
// the traces recorded (tools/game-oracle/w1j4_trace.py --table <name>)
const TRACES = ['c04', 'c10', 'mgr', 'c01', 'c02', 'c03', 'c06', 'c31'];
// other legs' functions still unported that a traced call may reach (a
// call that reaches one is counted as foreign): none since W1-J4b
const OPEN = [];
const tolerate = why => OPEN.some(a => why === '0x' + a + ' not ported');

// the thread block (fs:[0]: W1-J1's ports link their SEH frames there): the
// snapshot's in the whole steps, a zeroed page in the traces
const TEB = 0x0efe0000;
const addTeb = (R, st) => R.m.addSegment(TEB, st && st.regions.teb.len ? st.regions.teb.buf.slice(0, st.regions.teb.len) : new Uint8Array(0x1000));
const MASK = { u8: 0xff, u16: 0xffff, u32: 0xffffffff };

const haveSteps = fs.existsSync(path.join(STEPS, 'index.json'));
const idx = haveSteps ? GS.stepIndex(STEPS).records : [];
const files = haveSteps ? fs.readdirSync(STEPS).filter(x => /^\d{3}\.cmgs$/.test(x)).sort() : [];
// one state replayed forward (the steps are run in record order); a step
// earlier than the state's restarts the replay
let cur = null;
function stateAt(k) {
  if (!cur || cur.k > k) cur = { k: -1, st: GS.emptyState() };
  while (cur.k < k) {
    cur.k++;
    GS.applyRecord(cur.st, GS.decode(new Uint8Array(fs.readFileSync(path.join(STEPS, files[cur.k])))));
  }
  return cur.st;
}

// Runs a whole step: the port from the pre snapshot (the stack below esp
// kept as the snapshot has it: the original's frames read what is there),
// compared with the post snapshot.
function runStep(name, plant) {
  const pre = J4_STEPS[name];
  const post = idx.findIndex(r => r.kind === 'post' && r.pre === pre);
  const before = stateAt(pre);
  const meta = idx[pre];
  const R = T.runtimeAt(before, meta.esp - 4, undefined, true);
  addTeb(R, before);
  register(R);
  if (plant) plant(R);
  const a = meta.args;
  let eax, err = null;
  try { eax = R.call(parseInt(meta.callee, 16), meta.ecx, a[0], a[1], a[2]); } catch (e) { err = e; }
  const got = err ? null : GS.stateOf(R.m, R.env, before);
  const after = stateAt(post);
  const r = err ? null : compare(after, got);
  return { R, eax, err, after, got, r, meta: idx[post] };
}

for (const name of Object.keys(J4_STEPS).filter(want).filter(() => PART === 'all' || PART === 'step')) {
  const why = !haveSteps && 'no ' + STEPS;
  test(`whole step ${name} (pre record ${J4_STEPS[name]}) from its snapshot gives the next snapshot`, { skip: why }, () => {
    const { eax, err, after, got, r, meta } = runStep(name);
    assert.strictEqual(err, null, err && err.stack);
    assert.ok(r.equal, JSON.stringify(r.first && r.first.slice(0, 5)));
    const w = MASK[SPEC[parseInt(meta.callee, 16)].ret];
    assert.strictEqual((eax & w) >>> 0, (meta.eax & w) >>> 0, 'eax');
    assert.strictEqual(r.dead_bytes_differ, 0);
    const bad = GS.sameState(after, got).filter(x => x !== 'mem.stack' && x !== 'mem.teb');
    assert.deepStrictEqual(bad, []);
  });
}

// Call-level traces: every recorded call of a J4 port compared with the
// original's out state, with read checks.
for (const name of TRACES.filter(want).filter(() => PART === 'all' || PART === 'trace')) {
  const file = path.join(W1J4, name + '.trace');
  test(`J4 ports equal the original at every recorded call of trace ${name}`, { skip: !fs.existsSync(file) && 'no ' + file }, () => {
    const { spec } = require('./game-dbj4-spec.js');
    const meta = JSON.parse(fs.readFileSync(file.replace(/\.trace$/, '.json'), 'utf8'));
    const rf = file.replace(/\.trace$/, '.reads.json');
    const reads = fs.existsSync(rf) ? JSON.parse(fs.readFileSync(rf, 'utf8')) : null;
    // one pass per call depth keeps one call's runtime at a time (as J2)
    const depths = new Map();
    for (const rec of T.records(file)) {
      const e = rec.header.meta;
      if (e.ev !== 'in' || !spec[parseInt(e.f, 16)]) continue;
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
    for (const only of groups.values()) Object.assign(res, T.check(file, spec, register, { reads, hook: R => addTeb(R), only, tolerate }));
    const bad = Object.entries(res).filter(([, r]) => r.ok + (r.foreign || 0) !== r.calls)
      .map(([a, r]) => `${(+a).toString(16)}: ${r.calls - r.ok - (r.foreign || 0)}/${r.calls} ${JSON.stringify(r.bad.slice(0, 2))}`);
    assert.deepStrictEqual(bad, []);
    assert.deepStrictEqual(meta.rerun_differs, []);
    for (const [a, n] of Object.entries(meta.kept)) {
      if (spec[parseInt(a, 16)]) assert.strictEqual(res[parseInt(a, 16)] && res[parseInt(a, 16)].calls, n, a);
    }
    assert.ok(reads && Object.keys(reads).length > 0);
  });
}

// Reverse checks: a fault planted in a port makes the whole step differ.
const wrap = (R, addr, f) => { const g = R.port(addr); R.register({ [addr]: (R2, ...a) => f(g, R2, ...a) }); };
const PLANTED = [];             // values the W1-J4b plants changed
const RW = { 1: ['u8', 'w8'], 2: ['u16', 'w16'], 4: ['u32', 'w32'] };
const after = (addr, k, off, w) => nth(addr, k, (g, R2, hit, t, ...a) => {
  const r = g(R2, t, ...a);
  if (hit) { const p = u32x(t + off), v = R2.m[RW[w][0]](p); PLANTED.push(v); R2.m[RW[w][1]](p, v ^ 1); }
  return r;
});
const nth = (addr, k, f) => R => { let n = 0; wrap(R, addr, (g, R2, ...a) => f(g, R2, n++ === k, ...a)); };
const PLANTS = {
  // c04: the settings' u16 +8 read one bit off
  c04: nth(0x007a6190, 0, (g, R2, hit, t, s) => { const r = g(R2, t, s); if (hit) R2.m.w16(t + 8, R2.m.u16(t + 8) ^ 1); return r; }),
  // c10: the settings' u8 +0xc read one bit off (a pointer-array plant
  // here makes a qsort comparator fault instead of a difference)
  c10: nth(0x007a6190, 0, (g, R2, hit, t, s) => { const r = g(R2, t, s); if (hit) R2.m.w8(u32x(t) + 0xc, R2.m.u8(u32x(t) + 0xc) ^ 1); return r; }),
  // c07: the settings' u8 +6 read one bit off
  c07: nth(0x007a6190, 0, (g, R2, hit, t, s) => { const r = g(R2, t, s); if (hit) R2.m.w8(u32x(t) + 6, R2.m.u8(u32x(t) + 6) ^ 1); return r; }),
  // W1-J4b (the steps made whole): one field the call wrote, one bit off
  // after the k-th call; the field's value must be nonzero on save 222.
  // c01: ACTUAL_COMP::load's (007bba00, leg J3) u16 +0x7c (0089d410's byte
  // +0x11c is 0 on save 222)
  c01: after(0x007bba00, 0, 0x7c, 2),
  // c02: ACTUAL_COMP::load's (007bba00, leg J3) u16 +0x7c
  c02: after(0x007bba00, 0, 0x7c, 2),
  // c03: the same in c03
  c03: after(0x007bba00, 0, 0x7c, 2),
  // c06: the 3rd team statistics record read (007bca60): the year of its
  // first dated record's first date (u16 +0x2a; a flipped reference +0
  // faults instead)
  c06: after(0x007bca60, 2, 0x2a, 2),
  // c31: the stage part read 008b6ad0: its club reference +4
  c31: after(0x008b6ad0, 0, 4, 4),
  // mgr: the 2nd item appended with its tag byte one bit off
  mgr: nth(0x004cbf10, 1, (g, R2, hit, t, v) => { if (hit) R2.m.w8(v, R2.m.u8(v) ^ 1); return g(R2, t, v); }),
};
function u32x(v) { return v >>> 0; }
for (const [name, plant] of Object.entries(PLANTS).filter(([n]) => want(n) && (PART === 'all' || PART === 'plant'))) {
  test(`reverse check: a fault planted in step ${name} is reported`, { skip: !haveSteps && 'no ' + STEPS }, () => {
    PLANTED.length = 0;
    const { err, r } = runStep(name, plant);
    assert.strictEqual(err, null, err && err.stack);
    assert.ok(!r.equal);
    if (['c01', 'c02', 'c03', 'c06', 'c31'].includes(name)) assert.strictEqual(PLANTED.length, 1, 'the plant did not fire');
    assert.ok(PLANTED.every(v => v !== 0), 'planted on a zero value: ' + PLANTED);
  });
}
