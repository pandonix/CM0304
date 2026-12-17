// W1-G: the PERSON_NAME tables (src/game/game-db-names.js) against the
// original, call by call and for each name table's whole load step.
//
// Fixtures (copy/, save-derived, not in git; tests skip without them):
//   copy/game-oracle/w1g/<name>.trace  sampled call-level traces of the
//       three G steps (tools/game-oracle/w1g_trace.py) and their read
//       checks (<name>.reads.json); targeted cases in w1g/cases
//       (tools/game-oracle/w1g_cases.py);
//   copy/game-oracle/steps/222           the step snapshots (w1a_steps.py).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const T = require('./game-trace.js');
const GS = require('../game/game-state.js');
const { compare } = require('../game/game-cmp.js');
const Link = require('../game/game-db-link.js');
const Names = require('../game/game-db-names.js');
const { spec } = require('./game-dbg-spec.js');

const ROOT = path.join(__dirname, '..', '..');
const W1G = path.join(ROOT, 'copy', 'game-oracle', 'w1g');
const STEPS = path.join(ROOT, 'copy', 'game-oracle', 'steps', '222');
const register = R => Link.register(R, Names.PORTS);

const TRACES = fs.existsSync(W1G) ? fs.readdirSync(W1G).filter(f => f.endsWith('.trace')).sort()
  .map(f => [f.slice(0, -6), path.join(W1G, f)]) : [];
if (!TRACES.length) test('W1-G traces', { skip: 'no traces in ' + W1G }, () => {});

for (const [name, file] of TRACES) {
  test(`G ports equal the original at every recorded call of trace ${name}`, () => {
    const meta = JSON.parse(fs.readFileSync(file.replace(/\.trace$/, '.json'), 'utf8'));
    const rf = file.replace(/\.trace$/, '.reads.json');
    const reads = fs.existsSync(rf) ? JSON.parse(fs.readFileSync(rf, 'utf8')) : null;
    const res = T.check(file, spec, register, { reads });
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

// targeted cases (tools/game-oracle/w1g_cases.py)
const CASES = path.join(W1G, 'cases');
const CASE_FILES = fs.existsSync(CASES) ? fs.readdirSync(CASES).filter(f => f.endsWith('.cases')).sort() : [];
if (CASE_FILES.length) {
  const { checkCases } = require('./game-dbg-check.js');
  for (const f of CASE_FILES) {
    test(`targeted cases ${f}: the port leaves what the original left`, () => {
      const r = checkCases(path.join(CASES, f), register);
      assert.ok(r.calls > 0);
      assert.deepStrictEqual(r.bad, []);
    });
  }
}

// Each name table's load step from its snapshot to the next one.
const G_STEPS = { '00749e8e': 'PERSON_NAME 1', '00749ea8': 'PERSON_NAME 2', '00749ec2': 'PERSON_NAME 3' };
const haveSteps = fs.existsSync(path.join(STEPS, 'index.json'));
const idx = haveSteps ? GS.stepIndex(STEPS).records : [];

function runStep(call, plant) {
  const pre = idx.findIndex(r => r.kind === 'pre' && r.call === call);
  const post = idx.findIndex(r => r.kind === 'post' && r.pre === pre);
  const before = GS.replaySteps(STEPS, pre);
  const meta = before.meta;
  const R = T.runtimeAt(before, meta.esp - 4);
  register(R);
  if (plant) plant(R);
  const a = meta.args;
  const eax = R.call(parseInt(meta.callee, 16), meta.ecx, a[0], a[1], a[2], a[3]);
  const after = GS.replaySteps(STEPS, post);
  const got = GS.stateOf(R.m, R.env, after);
  return { R, eax, after, got, r: compare(after, got) };
}

for (const [call, what] of Object.entries(G_STEPS)) {
  test(`whole step ${call} (${what}) from its snapshot gives the next snapshot`, { skip: !haveSteps && 'no ' + STEPS }, () => {
    const { eax, after, got, r } = runStep(call);
    assert.strictEqual(eax & 0xff, after.meta.eax & 0xff);
    assert.ok(r.equal, JSON.stringify(r.first.slice(0, 5)));
    assert.strictEqual(r.dead_bytes_differ, 0);
    const bad = GS.sameState(after, got).filter(x => x !== 'mem.stack' && x !== 'mem.teb');
    assert.deepStrictEqual(bad, []);
  });
}

// Reverse checks: a fault planted in a port makes the whole step differ.
const wrap = (R, addr, f) => { const g = R.port(addr); R.register({ [addr]: (R2, ...a) => f(g, R2, ...a) }); };
const PLANTS = {
  // the 100th name's u16 +0x1c off by one after its read
  '00749e8e': R => { let n = 0; wrap(R, 0x00796c00, (g, R2, o, ...a) => { const r = g(R2, o, ...a); if (n++ === 100) R2.m.w16(o + 0x1c, R2.m.u16(o + 0x1c) ^ 1); return r; }); },
  // the 50th name's u32 +0x18 with its top bit flipped after its read
  '00749ea8': R => { let n = 0; wrap(R, 0x00796c00, (g, R2, o, ...a) => { const r = g(R2, o, ...a); if (n++ === 50) R2.m.w32(o + 0x18, R2.m.u32(o + 0x18) ^ 0x80000000); return r; }); },
  // the 7th constructor writes the padding after +0x1c
  '00749ec2': R => { let n = 0; wrap(R, 0x00606830, (g, R2, p) => { const r = g(R2, p); if (n++ === 7) R2.m.w16(p + 0x1e, 0x5a5a); return r; }); },
};
for (const [call, plant] of Object.entries(PLANTS)) {
  test(`reverse check: a fault planted in step ${call} (${G_STEPS[call]}) is reported`, { skip: !haveSteps && 'no ' + STEPS }, () => {
    const { r } = runStep(call, plant);
    assert.ok(!r.equal);
  });
}

// the browser global: the module loaded as a plain script
test('the W1-G module loads as a browser script (CMGameDbNames)', () => {
  const vm = require('vm');
  const ctx = vm.createContext({});
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'game', 'game-db-names.js'), 'utf8'), ctx, { filename: 'game-db-names' });
  assert.ok(ctx.CMGameDbNames);
  assert.deepStrictEqual(Object.keys(ctx.CMGameDbNames.PORTS).sort(), Object.keys(Names.PORTS).sort());
});
