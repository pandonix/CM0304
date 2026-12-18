// W1-M1: the leg-M1 ports of the small manager loads (src/game/
// game-db-small-mgrs.js) against the original, on save 222.
//
// Each manager load is one step of the load-game function 0043bb30 (pre
// records of copy/game-oracle/steps/222, tools/game-oracle/w1m1_trace.py):
// it is called once, so its in and out records in the call-level trace of
// the step are the whole step (G5): the port runs from the in state with
// every callee ported, and the out state must equal the original's
// (.data, heap, allocator, files, the caller's stack, eax). The step's
// own callees are compared at their sampled calls too, with read checks.
// Each step also has a reverse check: a fault planted in it must be
// reported as a difference.
//
// Fixtures (copy/, save-derived, not in git; tests skip without them):
//   copy/game-oracle/w1m1/<step>.trace  the sampled call-level trace of the
//       step, <step>.json, and its read checks (<step>.reads.json).
// W1M1_ONLY=<hex address>[,...] checks some ports only; W1M1_PART=trace |
// plant selects the kind of test; W1M1_STEP=<step>[,...] some steps only.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const T = require('./game-trace.js');
const { register } = require('./game-dbm1-link.js');

const ROOT = path.join(__dirname, '..', '..');
const W1M1 = path.join(ROOT, 'copy', 'game-oracle', 'w1m1');
const ONLY = process.env.W1M1_ONLY ? new Set(process.env.W1M1_ONLY.split(',').map(x => parseInt(x, 16))) : null;
const PART = process.env.W1M1_PART || 'all';
const STEPS_ONLY = process.env.W1M1_STEP ? new Set(process.env.W1M1_STEP.split(',')) : null;
// the thread block (fs:[0]: W1-J1's ports link their SEH frames there)
const TEB = 0x0efe0000;
const addTeb = R => R.m.addSegment(TEB, new Uint8Array(0x1000));

// the steps ported so far: trace name -> the manager load (whole step)
const STEPS = {
  regen: [0x0066d250, 'REGENERATION_MANAGER::load'],
  scout: [0x00674d30, 'SCOUT_MANAGER::load'],
  news: [0x0064f630, 'NEWS::load'],
  training: [0x006bf870, 'training load'],
};

// call depths of the traced functions (a pass per depth keeps one call's
// runtime at a time: see game-dbj2.test.js)
function groups(file, spec, want) {
  const d = new Map();
  for (const rec of T.records(file)) {
    const e = rec.header.meta;
    if (e.ev !== 'in' || !spec[parseInt(e.f, 16)]) continue;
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
  // regeneration: the 2nd 0x20-byte record read leaves its u32 +0 (nonzero on
  // save 222) one bit off
  regen: nth(0x0065e380, 1, (g, R2, hit, t, s, v) => { const r = g(R2, t, s, v); if (hit) R2.m.w32(t, R2.m.u32(t) ^ 1); return r; }),
  // scouts: the 3rd assignment read (0078bb20) leaves its u8 +0x48 (nonzero on
  // save 222) one bit off
  scout: nth(0x0078bb20, 2, (g, R2, hit, t, s) => { const r = g(R2, t, s); if (hit) R2.m.w8(t + 0x48, R2.m.u8(t + 0x48) ^ 2); return r; }),
  // news: the manager-appointed part read (0041f740, once) leaves its u16
  // +0x42 (nonzero on save 222) one bit off
  // training: the 6th 0071a450 item read leaves its u32 +4
  // (nonzero on save 222) one bit off
  training: nth(0x0071a450, 5, (g, R2, hit, t, s) => { const r = g(R2, t, s); if (hit) R2.m.w32(t + 4, R2.m.u32(t + 4) ^ 1); return r; }),
  news: nth(0x0041f740, 0, (g, R2, hit, t, s) => { const r = g(R2, t, s); if (hit) R2.m.w16(t + 0x42, R2.m.u16(t + 0x42) ^ 2); return r; }),
};

for (const [name, [top, label]] of Object.entries(STEPS)) {
  if (STEPS_ONLY && !STEPS_ONLY.has(name)) continue;
  const FILE = path.join(W1M1, name + '.trace');
  const HAVE = fs.existsSync(FILE);
  if (PART !== 'plant') {
    test(`M1 ports equal the original at every recorded call of step ${name} (${label}: the whole step)`, { skip: !HAVE && 'no ' + FILE }, () => {
      const { spec } = require('./game-dbm1-spec.js');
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
        if (spec[f] && (!ONLY || ONLY.has(f))) assert.strictEqual(res[f] && res[f].calls, n, a);
      }
      // the manager load is the whole step: called once, compared
      if (!ONLY || ONLY.has(top)) assert.strictEqual(res[top] && res[top].ok, 1, label);
      assert.ok(reads && Object.keys(reads).length > 0);
    });
  }
  if (PART !== 'trace' && PLANTS[name]) {
    test(`reverse check: a fault planted in step ${name} (${label}) is reported`, { skip: !HAVE && 'no ' + FILE }, () => {
      const { spec } = require('./game-dbm1-spec.js');
      const res = T.check(FILE, spec, R => { register(R); PLANTS[name](R); }, { hook: addTeb, only: [top] });
      assert.ok(res[top] && res[top].calls === 1 && res[top].ok === 0, JSON.stringify(res[top]));
      // a difference, not a port missing
      assert.ok(!/not ported|nported/.test(JSON.stringify(res[top].bad)), JSON.stringify(res[top].bad));
    });
  }
}
