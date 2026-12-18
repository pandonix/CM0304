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
const { register } = require('./game-dbj2-link.js');
const { SPEC } = require('../game/game-rules-groups.js');

const ROOT = path.join(__dirname, '..', '..');
const STEPS = path.join(ROOT, 'copy', 'game-oracle', 'steps', '222');
const W1J2 = path.join(ROOT, 'copy', 'game-oracle', 'w1j2');
const ONLY = process.env.W1J2_ONLY ? new Set(process.env.W1J2_ONLY.split(',')) : null;

// the steps: name -> pre record number (save 222)
const J2_STEPS = { setup1: 131, setup2: 133, setup3: 135, setup4: 137, setup5: 139, cfg: 141 };
const want = n => !ONLY || ONLY.has(n);
const PART = process.env.W1J2_PART || 'all';     // trace | step | all
// the thread block (fs:[0]: W1-J1's ports link their SEH frames there); a
// zeroed page in the traces, the snapshot's in the whole steps
const TEB = 0x0efe0000;
const addTeb = (R, st) => R.m.addSegment(TEB, st && st.regions.teb.len ? st.regions.teb.buf.slice(0, st.regions.teb.len) : new Uint8Array(0x1000));

for (const name of Object.keys(J2_STEPS).filter(want).filter(() => PART !== 'step')) {
  const file = path.join(W1J2, name + '.trace');
  test(`J2 ports equal the original at every recorded call of trace ${name}`, { skip: !fs.existsSync(file) && 'no ' + file }, () => {
    const { spec } = require('./game-dbj2-spec.js');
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
    for (const only of groups.values()) Object.assign(res, T.check(file, spec, register, { reads, hook: addTeb, only }));
    const bad = Object.entries(res).filter(([, r]) => r.ok !== r.calls)
      .map(([a, r]) => `${(+a).toString(16)}: ${r.calls - r.ok}/${r.calls} ${JSON.stringify(r.bad.slice(0, 2))}`);
    assert.deepStrictEqual(bad, []);
    assert.deepStrictEqual(meta.rerun_differs, []);
    for (const [a, n] of Object.entries(meta.kept)) {
      if (spec[parseInt(a, 16)]) assert.strictEqual(res[parseInt(a, 16)] && res[parseInt(a, 16)].calls, n, a);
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

function runStep(name, plant) {
  const pre = J2_STEPS[name];
  const post = idx.findIndex(r => r.kind === 'post' && r.pre === pre);
  const before = stateAt(pre);
  const meta = before.meta;
  const R = T.runtimeAt(before, meta.esp - 4);
  addTeb(R, before);
  register(R);
  if (plant) plant(R);
  const a = meta.args;
  const eax = R.call(parseInt(meta.callee, 16), meta.ecx, a[0], a[1], a[2], a[3]);
  const after = GS.replaySteps(STEPS, post);
  const got = GS.stateOf(R.m, R.env, after);
  return { R, eax, after, got, r: compare(after, got) };
}

for (const name of Object.keys(J2_STEPS).filter(want).filter(() => PART !== 'trace')) {
  test(`whole step ${name} (pre record ${J2_STEPS[name]}) from its snapshot gives the next snapshot`, { skip: !haveSteps && 'no ' + STEPS }, () => {
    const { eax, after, got, r } = runStep(name);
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
const wrap = (R, addr, f) => { const g = R.port(addr); R.register({ [addr]: (R2, ...a) => f(g, R2, ...a) }); };
const PLANTS = {
  // setup (wwclub): the group pointer pushed by 007ba6d0 (the residue that
  // ends in the fixture-group record) one bit off
  setup3: R => { wrap(R, 0x007ba6d0, (g, R2, t) => { const r = g(R2, t); R2.m.w8(R2.sp - 8 + 1, R2.m.u8(R2.sp - 8 + 1) ^ 1); return r; }); },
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
    const { r } = runStep(name.split(' ')[0], plant);
    assert.ok(!r.equal);
  });
}
