// W1-J3: the leg-J3 ports of the competition-manager load (src/game/
// game-rules-comps.js) against the original, on save 222.
//
// The step (pre record 143: 007b082f -> 007d0dd0 COMP_MANAGER::load) is
// cut into its part loads: 007d0dd0 calls each once, so a part load's in
// and out records in the call-level trace are a whole sub-step (G5): the
// port runs from the in state with every callee ported, and the out state
// must equal it (.data, heap, allocator, files, the caller's stack, eax).
// The part loads' own callees are compared at their sampled calls too,
// with read checks. Each sub-step also has a reverse check: a fault
// planted in it must be reported.
//
// Fixtures (copy/, save-derived, not in git; tests skip without them):
//   copy/game-oracle/w1j3/comp.trace  the sampled call-level trace of the
//       step (tools/game-oracle/w1j3_trace.py), comp.json, and its read
//       checks (comp.reads.json).
//   copy/game-oracle/steps/222  the step snapshots (w1a_steps.py), for the
//       whole step 143 -> 144.
// W1J3_ONLY=<hex address>[,...] checks some ports only; W1J3_PART=trace |
// plant | step selects the kind of test.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const T = require('./game-trace.js');
const GS = require('../game/game-state.js');
const { compare } = require('../game/game-cmp.js');
const { register } = require('./game-dbj3-link.js');

const ROOT = path.join(__dirname, '..', '..');
const W1J3 = path.join(ROOT, 'copy', 'game-oracle', 'w1j3');
const FILE = path.join(W1J3, 'comp.trace');
const HAVE = fs.existsSync(FILE);
const ONLY = process.env.W1J3_ONLY ? new Set(process.env.W1J3_ONLY.split(',').map(x => parseInt(x, 16))) : null;
const PART = process.env.W1J3_PART || 'all';
// the thread block (fs:[0]: W1-J1's ports link their SEH frames there)
const TEB = 0x0efe0000;
const addTeb = R => R.m.addSegment(TEB, new Uint8Array(0x1000));

// the part loads ported so far (sub-steps), by the address 007d0dd0 calls
const PARTS = {
  0x007f03a0: 'COMP_HOSTS::load',
  0x007f9970: 'DISCIPLINE::load',
  0x007db990: 'SQUAD_MANAGER::load',
  0x008b3f60: 'STADIUM_MANAGER::load',
  0x0080cd50: 'NATIONAL_TEAMS::load',
  0x007d0b80: '007d0b80 (day lists)',
  0x007da1e0: '007da1e0 (fixtures)',
  0x007ced10: '007ced10 (major fixture dates, the vf +0x10 at 007d0eca)',
  0x007cd5a0: '007cd5a0 (player stats)',
  0x007dfa40: '007dfa40 (match stats)',
  0x007f6490: 'FRIENDLY_MANAGER::load',
  0x00820430: 'RESERVES::load',
  // the step's own function, from its in record (the whole step from the
  // snapshots is the test further down)
  0x007d0dd0: 'COMP_MANAGER::load',
};
// callees with a reverse check of their own (called once in the step)
const CALLS = { 0x00978b90: 'the template engine 00978b90' };

// call depths of the traced functions (a pass per depth keeps one call's
// runtime at a time: see game-dbj2.test.js)
let depthsCache = null;
function depths(spec) {
  if (depthsCache) return depthsCache;
  const d = new Map();
  for (const rec of T.records(FILE)) {
    const e = rec.header.meta;
    if (e.ev !== 'in' || !spec[parseInt(e.f, 16)]) continue;
    const f = parseInt(e.f, 16);
    if (!d.has(f)) d.set(f, new Set());
    d.get(f).add(e.depth);
  }
  return (depthsCache = d);
}
function groups(spec, want) {
  const g = new Map();
  for (const [f, ds] of depths(spec)) {
    if (!want(f)) continue;
    const key = ds.size === 1 ? 'd' + [...ds][0] : 'f' + f;
    if (!g.has(key)) g.set(key, []);
    g.get(key).push(f);
  }
  return [...g.values()];
}
const bad = res => Object.entries(res).filter(([, r]) => r.ok !== r.calls)
  .map(([a, r]) => `${(+a).toString(16)}: ${r.calls - r.ok}/${r.calls} ${JSON.stringify(r.bad.slice(0, 2))}`);

if (PART === 'all' || PART === 'trace') {
  test('J3 ports equal the original at every recorded call of the step (sub-steps: the part loads)', { skip: !HAVE && 'no ' + FILE }, () => {
    const { spec } = require('./game-dbj3-spec.js');
    const meta = JSON.parse(fs.readFileSync(FILE.replace(/\.trace$/, '.json'), 'utf8'));
    const rf = FILE.replace(/\.trace$/, '.reads.json');
    const reads = fs.existsSync(rf) ? JSON.parse(fs.readFileSync(rf, 'utf8')) : null;
    const res = {};
    for (const only of groups(spec, f => !ONLY || ONLY.has(f))) {
      Object.assign(res, T.check(FILE, spec, register, { reads, hook: addTeb, only }));
    }
    assert.deepStrictEqual(bad(res), []);
    assert.deepStrictEqual(meta.rerun_differs, []);
    for (const [a, n] of Object.entries(meta.kept)) {
      const f = parseInt(a, 16);
      if (spec[f] && (!ONLY || ONLY.has(f))) assert.strictEqual(res[f] && res[f].calls, n, a);
    }
    // every part load ported is a whole sub-step: called once, compared
    for (const f of Object.keys(PARTS).map(Number)) {
      if (!ONLY || ONLY.has(f)) assert.strictEqual(res[f] && res[f].ok, 1, PARTS[f]);
    }
    assert.ok(reads && Object.keys(reads).length > 0);
  });
}

// Reverse checks: a fault planted in a sub-step makes it differ.
const wrap = (addr, f) => R => { const g = R.port(addr); R.register({ [addr]: (R2, ...a) => f(g, R2, ...a) }); };
const nth = (addr, k, f) => R => { let n = 0; wrap(addr, (g, R2, ...a) => f(g, R2, n++ === k, ...a))(R); };
const PLANTS = {
  // COMP_HOSTS: the 3rd year record read leaves its u16 +4 one bit off
  0x007f03a0: nth(0x007edf10, 2, (g, R2, hit, t, s) => { const r = g(R2, t, s); if (hit) R2.m.w16(t + 4, R2.m.u16(t + 4) ^ 1); return r; }),
  // DISCIPLINE: the second u16 read fails (the load ends false on the
  // close-again path; save 222's counts are 0, so a record fault would
  // not be visible)
  0x007f9970: nth(0x009741b0, 1, (g, R2, hit, s, p) => (hit ? 0 : g(R2, s, p))),
  // SQUAD_MANAGER: the 2nd squad-number item stored with its word one off
  // (first choice, the 5th, does not exist: save 222 has 3)
  0x007db990: nth(0x007cf520, 1, (g, R2, hit, a, w, h) => g(R2, a, w, hit ? (h ^ 1) : h)),
  // STADIUM_MANAGER: the 100th stadium choice's first reference one bit off
  0x008b3f60: nth(0x008b32e0, 99, (g, R2, hit, t, s) => { const r = g(R2, t, s); if (hit) R2.m.w32(t + 4, R2.m.u32(t + 4) ^ 4); return r; }),
  // NATIONAL_TEAMS: the competition found by id one bit off (first
  // choice, a team reference, is not reached: save 222 has no records)
  0x0080cd50: nth(0x00404230, 0, (g, R2, hit, c, id) => { const r = g(R2, c, id); return hit ? (r ^ 4) >>> 0 : r; }),
  // 007ced10: the 4th record's u32 +0xc one bit off
  0x007ced10: nth(0x007ce6e0, 3, (g, R2, hit, t, s) => { const r = g(R2, t, s); if (hit) R2.m.w32(t + 0xc, R2.m.u32(t + 0xc) ^ 1); return r; }),
  // 007da1e0: the 10th fixture read leaves its u8 +0x15 one bit off
  0x007da1e0: nth(0x007b4600, 9, (g, R2, hit, t, s) => { const r = g(R2, t, s); if (hit) R2.m.w8(t + 0x15, R2.m.u8(t + 0x15) ^ 1); return r; }),
  // 007d0b80: the 7th day-list append goes to the next day's list
  0x007d0b80: nth(0x007cf450, 6, (g, R2, hit, t, pp, flag) => g(R2, hit ? t + 0x10 : t, pp, flag)),
  // 007cd5a0: the 1000th player stats record read leaves its u8 +0x26 one
  // bit off
  // 007dfa40: the 5th id appended to a match stats array one bit off
  0x007dfa40: nth(0x007ded10, 4, (g, R2, hit, a, item) => g(R2, a, hit ? (item ^ 1) >>> 0 : item)),
  // FRIENDLY_MANAGER: the 5th byte appended to the i16-count array one
  // bit off
  0x007f6490: nth(0x006ddf90, 4, (g, R2, hit, a, item) => { if (hit) R2.m.w8(item, R2.m.u8(item) ^ 1); return g(R2, a, item); }),
  // RESERVES: ACTUAL_COMP::load leaves its u16 +0x7c (a year, not 0 on
  // save 222) one bit off
  0x00820430: nth(0x007bba00, 0, (g, R2, hit, t, f) => { const r = g(R2, t, f); if (hit) R2.m.w16(t + 0x7c, R2.m.u16(t + 0x7c) ^ 1); return r; }),
  // the template engine: the number given to 0097d840 one off (the
  // competition's member name then differs in one unit)
  0x00978b90: nth(0x0097d840, 0, (g, R2, hit, t, v) => g(R2, t, hit ? (v + 1) >>> 0 : v)),
  // COMP_MANAGER::load: the 3rd stadium choice's first reference one bit
  // off (in the last part but one)
  0x007d0dd0: nth(0x008b32e0, 2, (g, R2, hit, t, s) => { const r = g(R2, t, s); if (hit) R2.m.w32(t + 4, R2.m.u32(t + 4) ^ 4); return r; }),
  0x007cd5a0: nth(0x007ca810, 999, (g, R2, hit, t, s) => { const r = g(R2, t, s); if (hit) R2.m.w8(t + 0x26, R2.m.u8(t + 0x26) ^ 1); return r; }),
};
if (PART === 'all' || PART === 'plant') {
  for (const [a, plant] of Object.entries(PLANTS)) {
    const f = Number(a);
    if (ONLY && !ONLY.has(f)) continue;
    test(`reverse check: a fault planted in sub-step ${PARTS[f] || CALLS[f]} is reported`, { skip: !HAVE && 'no ' + FILE }, () => {
      const { spec } = require('./game-dbj3-spec.js');
      const res = T.check(FILE, spec, R => { register(R); plant(R); }, { hook: addTeb, only: [f] });
      assert.ok(res[f] && res[f].calls === 1 && res[f].ok === 0, JSON.stringify(res[f]));
      // a difference, not a port missing
      assert.ok(!/not ported/.test(JSON.stringify(res[f].bad)), JSON.stringify(res[f].bad));
    });
  }
}

// The whole step (pre record 143: 007b082f -> 007d0dd0) from its snapshot
// to the next (no splices: every callee is a port), as game-dbj4.test.js
// runs its steps: every live block, the allocator, the files and eax.
const STEPS = path.join(ROOT, 'copy', 'game-oracle', 'steps', '222');
const haveSteps = fs.existsSync(path.join(STEPS, 'index.json'));
const PRE = 143;
function runStep(plant) {
  const idx = GS.stepIndex(STEPS).records;
  const files = fs.readdirSync(STEPS).filter(x => /^\d{3}\.cmgs$/.test(x)).sort();
  const post = idx.findIndex(r => r.kind === 'post' && r.pre === PRE);
  const st = GS.emptyState();
  const upTo = k => { for (let i = upTo.k + 1; i <= k; i++) GS.applyRecord(st, GS.decode(new Uint8Array(fs.readFileSync(path.join(STEPS, files[i]))))); upTo.k = k; };
  upTo.k = -1;
  upTo(PRE);
  const meta = idx[PRE];
  const R = T.runtimeAt(st, meta.esp - 4, undefined, true);
  R.m.addSegment(TEB, st.regions.teb.len ? st.regions.teb.buf.slice(0, st.regions.teb.len) : new Uint8Array(0x1000));
  register(R);
  if (plant) plant(R);
  let eax, err = null;
  try { eax = R.call(parseInt(meta.callee, 16), meta.ecx, meta.args[0]); } catch (e) { err = e; }
  const got = err ? null : GS.stateOf(R.m, R.env, st);
  upTo(post);
  const r = err ? null : compare(st, got);
  return { eax, err, after: st, got, r, meta: idx[post], callee: meta.callee };
}
if ((PART === 'all' || PART === 'step') && (!ONLY || ONLY.has(0x007d0dd0))) {
  test(`whole step COMP_MANAGER::load (pre record ${PRE}) from its snapshot gives the next snapshot`, { skip: !haveSteps && 'no ' + STEPS }, () => {
    const { eax, err, after, got, r, meta, callee } = runStep();
    assert.strictEqual(callee, '007d0dd0');
    assert.strictEqual(err, null, err && err.stack);
    assert.ok(r.equal, JSON.stringify(r.first && r.first.slice(0, 5)));
    assert.strictEqual(eax & 0xff, meta.eax & 0xff, 'eax');
    assert.strictEqual(r.dead_bytes_differ, 0);
    const bad = GS.sameState(after, got).filter(x => x !== 'mem.stack' && x !== 'mem.teb');
    assert.deepStrictEqual(bad, []);
  });
}
if ((PART === 'all' || PART === 'plant') && (!ONLY || ONLY.has(0x007d0dd0))) {
  test('reverse check: a fault planted in the whole step is reported', { skip: !haveSteps && 'no ' + STEPS }, () => {
    const { err, r } = runStep(PLANTS[0x007d0dd0]);
    assert.strictEqual(err, null, err && err.stack);
    assert.ok(!r.equal);
  });
}
