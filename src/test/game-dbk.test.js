// W1-K: the match-event config (src/game/game-events-cfg.js) against the
// original, call by call and for the whole load step 0043c3b1
// (MATCH_EVENT_HANDLER::load_config 008ef950, events.cfg).
//
// Fixtures (copy/, save-derived, not in git; tests skip without them):
//   copy/game-oracle/w1k/<name>.trace  sampled call-level traces
//       (tools/game-oracle/w1k_trace.py) and their read checks
//       (<name>.reads.json); targeted cases in w1k/cases
//       (tools/game-oracle/w1k_cases.py);
//   copy/game-oracle/steps/222           the step snapshots (w1a_steps.py).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const T = require('./game-trace.js');
const GS = require('../game/game-state.js');
const { compare } = require('../game/game-cmp.js');
const K = require('../game/game-events-cfg.js');
const { register } = require('./game-dbk-link.js');
const { spec } = require('./game-dbk-spec.js');

const ROOT = path.join(__dirname, '..', '..');
const W1K = path.join(ROOT, 'copy', 'game-oracle', 'w1k');
const STEPS = path.join(ROOT, 'copy', 'game-oracle', 'steps', '222');

const TRACES = fs.existsSync(W1K) ? fs.readdirSync(W1K).filter(f => f.endsWith('.trace')).sort()
  .map(f => [f.slice(0, -6), path.join(W1K, f)]) : [];
if (!TRACES.length) test('W1-K traces', { skip: 'no traces in ' + W1K }, () => {});

for (const [name, file] of TRACES) {
  test(`K ports equal the original at every recorded call of trace ${name}`, () => {
    const meta = JSON.parse(fs.readFileSync(file.replace(/\.trace$/, '.json'), 'utf8'));
    const rf = file.replace(/\.trace$/, '.reads.json');
    const reads = fs.existsSync(rf) ? JSON.parse(fs.readFileSync(rf, 'utf8')) : null;
    const res = T.check(file, spec, R => register(R), { reads });
    const bad = Object.entries(res).filter(([, r]) => r.ok !== r.calls)
      .map(([a, r]) => `${(+a).toString(16)}: ${r.calls - r.ok}/${r.calls} ${JSON.stringify(r.bad.slice(0, 2))}`);
    assert.deepStrictEqual(bad, []);
    if (meta.rerun_differs) assert.deepStrictEqual(meta.rerun_differs, []);
    for (const [a, n] of Object.entries(meta.kept || meta.calls)) {
      if (spec[parseInt(a, 16)]) assert.strictEqual(res[parseInt(a, 16)] && res[parseInt(a, 16)].calls, n, a);
    }
    if (reads) assert.ok(Object.keys(reads).length > 0);
  });
}

// targeted cases (tools/game-oracle/w1k_cases.py)
const CASES = path.join(W1K, 'cases');
const CASE_FILES = fs.existsSync(CASES) ? fs.readdirSync(CASES).filter(f => f.endsWith('.cases')).sort() : [];
if (CASE_FILES.length) {
  const { checkCases } = require('./game-dbk-check.js');
  for (const f of CASE_FILES) {
    test(`targeted cases ${f}: the port leaves what the original left`, () => {
      const r = checkCases(path.join(CASES, f), R => register(R));
      assert.ok(r.calls > 0);
      assert.deepStrictEqual(r.bad, []);
    });
  }
}

// The whole step from its snapshot to the next one.
const haveSteps = fs.existsSync(path.join(STEPS, 'index.json'));
const idx = haveSteps ? GS.stepIndex(STEPS).records : [];
const CALL = '0043c3b1';

function runStep(plant) {
  const pre = idx.findIndex(r => r.kind === 'pre' && r.call === CALL);
  const post = idx.findIndex(r => r.kind === 'post' && r.pre === pre);
  const before = GS.replaySteps(STEPS, pre);
  const meta = before.meta;
  const R = T.runtimeAt(before, meta.esp - 4);
  register(R);
  if (plant) plant(R);
  const eax = R.call(parseInt(meta.callee, 16), meta.ecx);
  const after = GS.replaySteps(STEPS, post);
  const got = GS.stateOf(R.m, R.env, after);
  return { R, eax, after, got, r: compare(after, got) };
}

test('whole step 0043c3b1 (load_config) from its snapshot gives the next snapshot', { skip: !haveSteps && 'no ' + STEPS }, () => {
  const { eax, after, got, r } = runStep();
  assert.strictEqual(eax & 0xff, after.meta.eax & 0xff);
  assert.ok(r.equal, JSON.stringify(r.first.slice(0, 5)));
  assert.strictEqual(r.dead_bytes_differ, 0);
  const bad = GS.sameState(after, got).filter(x => x !== 'mem.stack' && x !== 'mem.teb');
  assert.deepStrictEqual(bad, []);
});

// Reverse checks: a fault planted in a port makes the whole step differ.
const wrap = (R, addr, f) => { const g = R.port(addr); R.register({ [addr]: (R2, ...a) => f(g, R2, ...a) }); };
const PLANTS = {
  'a number of the 500th token off by one': R => { let n = 0; wrap(R, 0x0097a0f0, (g, R2, s) => { const v = g(R2, s); return n++ === 500 ? v + 1 : v; }); },
  'the 10th event text with a stray word at +0x24': R => { let n = 0; wrap(R, 0x008ea0c0, (g, R2, p) => { const r = g(R2, p); if (n++ === 10) R2.m.w32(p + 0x24, 0x12345678); return r; }); },
  'the language id read one higher': R => { wrap(R, 0x00401230, (g, R2, o) => (g(R2, o) + 1) >>> 0); },
};
for (const [what, plant] of Object.entries(PLANTS)) {
  test(`reverse check: ${what} is reported`, { skip: !haveSteps && 'no ' + STEPS }, () => {
    const { r } = runStep(plant);
    assert.ok(!r.equal);
  });
}

// the browser global: the module loaded as a plain script after its dependencies
test('the W1-K module loads as a browser script (CMGameEventsCfg)', () => {
  const vm = require('vm');
  const ctx = vm.createContext({});
  for (const f of ['core/crt', 'core/string-pool', 'core/string-alloc', 'game/game-events-cfg']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', f + '.js'), 'utf8'), ctx, { filename: f });
  }
  assert.ok(ctx.CMGameEventsCfg);
  assert.deepStrictEqual(Object.keys(ctx.CMGameEventsCfg.PORTS).sort(), Object.keys(K.PORTS).sort());
});
