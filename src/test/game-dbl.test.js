// W1-L: the leg-L ports of the big manager loads (src/game/
// game-db-managers.js) against the original, on save 222.
//
// Each manager load is one step of the load-game function 0043bb30 (pre
// records of copy/game-oracle/steps/222, tools/game-oracle/w1l_trace.py):
// it is called once, so its in and out records in the call-level trace of
// the step are the whole step (G5): the port runs from the in state with
// every callee ported, and the out state must equal the original's
// (.data, heap, allocator, files, the caller's stack, eax). The step's
// own callees are compared at their sampled calls too, with read checks.
// Each step also has a reverse check: a fault planted in it must be
// reported as a difference.
//
// Fixtures (copy/, save-derived, not in git; tests skip without them):
//   copy/game-oracle/w1l/<step>.trace  the sampled call-level trace of the
//       step, <step>.json, and its read checks (<step>.reads.json).
// W1L_ONLY=<hex address>[,...] checks some ports only; W1L_PART=trace |
// plant selects the kind of test; W1L_STEP=<step>[,...] some steps only.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const T = require('./game-trace.js');
const { register } = require('./game-dbl-link.js');

const ROOT = path.join(__dirname, '..', '..');
const W1L = path.join(ROOT, 'copy', 'game-oracle', 'w1l');
const ONLY = process.env.W1L_ONLY ? new Set(process.env.W1L_ONLY.split(',').map(x => parseInt(x, 16))) : null;
const PART = process.env.W1L_PART || 'all';
const STEPS_ONLY = process.env.W1L_STEP ? new Set(process.env.W1L_STEP.split(',')) : null;
// the thread block (fs:[0]: W1-J1's ports link their SEH frames there)
const TEB = 0x0efe0000;
const addTeb = R => R.m.addSegment(TEB, new Uint8Array(0x1000));

// the steps ported so far: step -> the manager load (whole step), its
// label, partial (only the ported callees compared), the trace's name when
// it is not the step's
const STEPS = {
  prm: [0x006578a0, 'PERSON_RECORD_MANAGER::load'],
  transfer: [0x006d5600, '006d5600 (transfers)'],
  award: [0x005d5550, 'AWARD_MANAGER::load'],
  // re-recorded by W1-L4 (tools/game-oracle/w1l_trace.py --step 273 --name
  // tactics-l4) with relay 3's four ports without an export entry traced too
  tactics: [0x006a88d0, '006a88d0 (tactics)', false, 'tactics-l4'],
  tcr: [0x006b4980, 'TEAM_CONTAINER_RECORD_MANAGER::load'],
};

// Ports the trace cannot compare call by call: 006a6350 ends in a jump to
// a function that is not traced (004a30b0), so the trace closes its call
// at a later return (eax and the state of the caller's next call); it is
// compared inside its callers and the whole step. 006ac420 (W1-L4) ends in
// a jump to 00738360, likewise not traced.
const NOT_PER_CALL = new Set([0x006a6350, 0x006ac420]);

// call depths of the traced functions (a pass per depth keeps one call's
// runtime at a time: see game-dbj2.test.js)
function groups(file, spec, want) {
  const d = new Map();
  for (const rec of T.records(file)) {
    const e = rec.header.meta;
    if (e.ev !== 'in' || !spec[parseInt(e.f, 16)] || NOT_PER_CALL.has(parseInt(e.f, 16))) continue;
    const f = parseInt(e.f, 16);
    if (!d.has(f)) d.set(f, new Set());
    d.get(f).add(e.depth);
  }
  const g = new Map();
  for (const [f, ds] of d) {
    if (!want(f)) continue;
    const key = ds.size === 1 ? 'd' + [...ds][0] : 'f' + f;
    if (!g.has(key)) g.set(key, []);
    g.get(key).push(f);
  }
  return [...g.values()];
}
const bad = res => Object.entries(res).filter(([, r]) => r.ok !== r.calls)
  .map(([a, r]) => `${(+a).toString(16)}: ${r.calls - r.ok}/${r.calls} ${JSON.stringify(r.bad.slice(0, 2))}`);

// Reverse checks: a fault planted in a step makes it differ.
const wrap = (addr, f) => R => { const g = R.port(addr); R.register({ [addr]: (R2, ...a) => f(g, R2, ...a) }); };
const nth = (addr, k, f) => R => { let n = 0; wrap(addr, (g, R2, ...a) => f(g, R2, n++ === k, ...a))(R); };
const PLANTS = {
  // PERSON_RECORD_MANAGER: the 1000th history read leaves its u16 +0x9c
  // one bit off
  prm: nth(0x00655960, 999, (g, R2, hit, t, s, v) => { const r = g(R2, t, s, v); if (hit) R2.m.w16(t + 0x9c, R2.m.u16(t + 0x9c) ^ 1); return r; }),
  // transfers: the 10th offer's base read leaves its u32 +0x14 one bit off
  transfer: nth(0x00719770, 9, (g, R2, hit, t, s, mg) => { const r = g(R2, t, s, mg); if (hit) R2.m.w32(t + 0x14, R2.m.u32(t + 0x14) ^ 1); return r; }),
  // awards: the 100th award entry read leaves its u16 +0x12 one bit off
  // (a field the read sets from the save)
  award: nth(0x004047f0, 99, (g, R2, hit, t, s) => { const r = g(R2, t, s); if (hit) R2.m.w16(t + 0x12, R2.m.u16(t + 0x12) ^ 1); return r; }),
  // awards, second: the award entry size (00402e10, worked out in this
  // step) one more, so the team award file's record size (+0x94) differs
  award_size: wrap(0x00402e10, (g, R2) => (g(R2) + 1) >>> 0),
  // tactics: the 100th TACTICS read leaves its u32 +0x2a (read from the
  // save) one bit off
  tactics: nth(0x008c0790, 99, (g, R2, hit, t, s) => { const r = g(R2, t, s); if (hit) R2.m.w32(t + 0x2a, R2.m.u32(t + 0x2a) ^ 1); return r; }),
  // tactics, second: the last TEAM_LAST_TACTICS read (the step's 2792nd)
  // leaves the flag it sets in .data (00d1cf80, 1 after the step) at 0
  tactics_flag: nth(0x006a5e10, 2791, (g, R2, hit, t, s) => { const r = g(R2, t, s); if (hit) R2.m.w32(0x00d1cf80, 0); return r; }),
  // team container records: the 100th team container read (006b1c10)
  // leaves its u32 +0x18 (read from the save; nonzero there on save 222,
  // checked) one bit off
  tcr: nth(0x006b1c10, 99, (g, R2, hit, t, s) => {
    const r = g(R2, t, s);
    if (hit) { PLANTED.tcr = R2.m.u32(t + 0x18); R2.m.w32(t + 0x18, R2.m.u32(t + 0x18) ^ 1); }
    return r;
  }),
  // team container records, second: the team container record size
  // (006b2910, worked out in this step) one more, so the second file
  // object's record size (+0x94) differs
  tcr_size: wrap(0x006b2910, (g, R2) => (g(R2) + 1) >>> 0),
};
// the original values the plants changed (a plant in a field that is 0 on
// the save would show less)
const PLANTED = {};
const PLANT_NONZERO = { tcr: true };
// further plants of a step: name -> the step they go in
const PLANT_STEP = { award_size: 'award', tactics_flag: 'tactics', tcr_size: 'tcr' };

for (const [name, [top, label, partial, traceName]] of Object.entries(STEPS)) {
  if (STEPS_ONLY && !STEPS_ONLY.has(name)) continue;
  const FILE = path.join(W1L, (traceName || name) + '.trace');
  const HAVE = fs.existsSync(FILE);
  if (PART !== 'plant') {
    test(`L ports equal the original at every recorded call of step ${name} (${label}: ${partial ? 'the ported callees only' : 'the whole step'})`, { skip: !HAVE && 'no ' + FILE }, () => {
      const { spec } = require('./game-dbl-spec.js');
      const meta = JSON.parse(fs.readFileSync(FILE.replace(/\.trace$/, '.json'), 'utf8'));
      const rf = FILE.replace(/\.trace$/, '.reads.json');
      const reads = fs.existsSync(rf) ? JSON.parse(fs.readFileSync(rf, 'utf8')) : null;
      const res = {};
      for (const only of groups(FILE, spec, f => !ONLY || ONLY.has(f))) {
        Object.assign(res, T.check(FILE, spec, register, { reads, hook: addTeb, only }));
      }
      assert.deepStrictEqual(bad(res), []);
      assert.deepStrictEqual(meta.rerun_differs, []);
      for (const [a, n] of Object.entries(meta.kept)) {
        const f = parseInt(a, 16);
        if (spec[f] && !NOT_PER_CALL.has(f) && (!ONLY || ONLY.has(f))) assert.strictEqual(res[f] && res[f].calls, n, a);
      }
      // the manager load is the whole step: called once, compared
      if (!partial && (!ONLY || ONLY.has(top))) assert.strictEqual(res[top] && res[top].ok, 1, label);
      assert.ok(reads && Object.keys(reads).length > 0);
    });
  }
  const plants = Object.keys(PLANTS).filter(k => (PLANT_STEP[k] || k) === name);
  if (PART !== 'trace') for (const pk of plants) {
    test(`reverse check: a fault planted in step ${name} (${label}${pk !== name ? ', ' + pk : ''}) is reported`, { skip: !HAVE && 'no ' + FILE }, () => {
      const { spec } = require('./game-dbl-spec.js');
      const res = T.check(FILE, spec, R => { register(R); PLANTS[pk](R); }, { hook: addTeb, only: [top] });
      assert.ok(res[top] && res[top].calls === 1 && res[top].ok === 0, JSON.stringify(res[top]));
      // a difference, not a port missing
      assert.ok(!/not ported|nported/.test(JSON.stringify(res[top].bad)), JSON.stringify(res[top].bad));
      if (PLANT_NONZERO[pk]) assert.ok(PLANTED[pk], `${pk}: the planted field is 0 on the save`);
    });
  }
}
