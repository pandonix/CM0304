// W1-F: the geography and club tables (src/game/game-db-club.js,
// game-db-geo.js) against the original, call by call and for each table's
// whole load step.
//
// Fixtures (copy/, save-derived, not in git; tests skip without them):
//   copy/game-oracle/w1f/<table>.trace  sampled call-level traces of the
//       five F steps (tools/game-oracle/w1f_trace.py) and their read
//       checks (<table>.reads.json); targeted cases in w1f/cases
//       (tools/game-oracle/w1f_cases.py);
//   copy/game-oracle/steps/222           the step snapshots (w1a_steps.py).
// Every callee of the F steps has a port (W1-C/D/E and leg F); no stand-ins.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const T = require('./game-trace.js');
const GS = require('../game/game-state.js');
const { compare } = require('../game/game-cmp.js');
const Link = require('../game/game-db-link.js');
const { spec } = require('./game-dbf-spec.js');
const { checkCases, knownGap } = require('./game-dbf-check.js');

const ROOT = path.join(__dirname, '..', '..');
const W1F = path.join(ROOT, 'copy', 'game-oracle', 'w1f');
const STEPS = path.join(ROOT, 'copy', 'game-oracle', 'steps', '222');
const register = R => Link.register(R);

const TRACES = fs.existsSync(W1F) ? fs.readdirSync(W1F).filter(f => f.endsWith('.trace')).sort()
  .map(f => [f.slice(0, -6), path.join(W1F, f)]) : [];
if (!TRACES.length) test('W1-F traces', { skip: 'no ' + W1F }, () => {});

for (const [name, file] of TRACES) {
  test(`F ports equal the original at every recorded call of trace ${name}`, () => {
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

// targeted cases (tools/game-oracle/w1f_cases.py)
const CASES = path.join(W1F, 'cases');
const CASE_FILES = fs.existsSync(CASES) ? fs.readdirSync(CASES).filter(f => f.endsWith('.cases')).sort() : [];
// Known gaps (game-dbf-check.js GAPS): the check-flag case of four table
// instances stops in another leg's deleting destructor, not ported. Exactly
// those cases may stop there, and only with that error; every other case
// must match.
for (const f of CASE_FILES) {
  test(`targeted cases ${f}: the port leaves what the original left`, () => {
    const r = checkCases(path.join(CASES, f), register, { maxBad: 1000 });
    assert.ok(r.calls > 0);
    const bad = r.bad.filter(b => !knownGap(f, b.case, b.why));
    assert.deepStrictEqual(bad, []);
  });
}

// Each F table's load step from its snapshot to the next one.
const F_STEPS = { '00749d43': 'CITY', '00749d80': 'CLUB', '00749dc1': 'COMP', '00749e74': 'NATION', '00749f37': 'STADIUM' };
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

for (const [call, what] of Object.entries(F_STEPS)) {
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
  // CITY: the 10th record's +0x2c byte off by one after its read
  '00749d43': R => { let n = 0; wrap(R, 0x007819d0, (g, R2, o, ...a) => { const r = g(R2, o, ...a); if (n++ === 10) R2.m.w8(o + 0x2c, R2.m.u8(o + 0x2c) ^ 1); return r; }); },
  // CLUB: the finance inner table skips its version-gated last field
  '00749d80': R => { let n = 0; wrap(R, 0x0077a930, (g, R2, o, s) => (n++ === 3 ? 1 : g(R2, o, s))); },
  // COMP: the third record's colours shifted after its read
  '00749dc1': R => { let n = 0; wrap(R, 0x0079cb90, (g, R2, d, s) => { const r = g(R2, d, s); if (n++ === 2) R2.m.w32(d + 4, R2.m.u32(d)); return r; }); },
  // NATION: one ring value stored off by one
  '00749e74': R => { let n = 0; wrap(R, 0x0075e290, (g, R2, a, v) => g(R2, a, n++ === 5 ? v + 1 : v)); },
  // STADIUM: the capacity floor not applied
  '00749f37': R => { let n = 0; wrap(R, 0x00793620, (g, R2, o, ...a) => { const r = g(R2, o, ...a); if (n++ === 7) R2.m.w32(o + 0x28, R2.m.u32(o + 0x28) + 1); return r; }); },
};
for (const [call, plant] of Object.entries(PLANTS)) {
  test(`reverse check: a fault planted in step ${call} (${F_STEPS[call]}) is reported`, { skip: !haveSteps && 'no ' + STEPS }, () => {
    const { r } = runStep(call, plant);
    assert.ok(!r.equal);
  });
}

// the browser globals: the modules loaded as plain scripts, in page order
test('the W1-F modules load as browser scripts (CMGameDbClub, CMGameDbGeo) and register through CMGameDbLink', () => {
  const vm = require('vm');
  const ctx = vm.createContext({});
  for (const f of ['core/mem', 'core/string-pool', 'core/string-alloc', 'core/outer-strings', 'game/game-mem',
    'game/game-env', 'game/game-rt', 'game/game-stream', 'game/game-files', 'game/game-util', 'game/game-text',
    'core/crt', 'game/game-rules-base', 'game/game-matchday', 'game/game-matchday-b3', 'game/game-matchday-b4b', 'game/game-matchday-b5', 'game/game-matchday-b6', 'game/game-matchday-b4a', 'game/game-matchday-b7', 'game/game-day-lp', 'game/game-day-db', 'game/game-day-md1', 'game/game-day-md2', 'game/game-day-h1', 'game/game-day-fx', 'game/game-day-ma', 'game/game-day-cr', 'game/game-day-md3', 'game/game-day-mb', 'game/game-day-wg', 'game/game-day-wg2', 'game/game-day-hnp', 'game/game-day-ai1', 'game/game-day-news', 'game/game-day-szn', 'game/game-day-item', 'game/game-day-szn2', 'game/game-day-con', 'game/game-day-cdue', 'game/game-day-tof', 'game/game-day-shl', 'game/game-day-slr', 'game/game-day-sld', 'game/game-day-slv', 'game/game-day-src', 'game/game-day-sco', 'game/game-day-cde', 'game/game-day-ctr', 'game/game-day-val', 'game/game-day-wag', 'game/game-day-shn', 'game/game-day-prw', 'game/game-day-med', 'game/game-day-mor', 'game/game-day-cwg', 'game/game-day-ask', 'game/game-day-trn', 'game/game-day-slt', 'game/game-day-cdy', 'game/game-day-mov', 'game/game-day-sm1', 'game/game-day-sm2', 'game/game-day-qkm', 'game/game-day-clb', 'game/game-day-fin', 'game/game-day-tr2', 'game/game-day-mdx', 'game/game-day-d22', 'game/game-day-tre', 'game/game-day-s07', 'game/game-day-m22', 'game/game-day-s08', 'game/game-day-s10', 'game/game-day-s09', 'game/game-day-s11', 'game/game-day-r4', 'game/game-new-br', 'game/game-new-n9', 'game/game-new-n3', 'game/game-new-n8', 'game/game-new-n11', 'game/game-new-n2', 'game/game-new-n5', 'game/game-new-n10', 'game/game-new-n1', 'game/game-new-n12', 'game/game-new-n4', 'game/game-new-n7', 'game/game-day-sea', 'game/game-day-se2', 'game/game-day-se3', 'game/game-day-yr1', 'game/game-day-yr2', 'game/game-day-wa1', 'game/game-day-wa2', 'game/game-day-wa3', 'game/game-day-wa4', 'game/game-day-lin', 'game/game-day-hum', 'game/game-day-msg', 'game/game-day-use', 'game/game-day-txt', 'game/game-day-tx2', 'game/game-new-n6', 'game/game-load', 'game/game-db-pool', 'game/game-db-table', 'game/game-db-small', 'game/game-db-clear',
    'game/game-db-head', 'game/game-db-crt', 'game/game-db-club', 'game/game-db-geo', 'game/game-db-link']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', f + '.js'), 'utf8'), ctx, { filename: f });
  }
  for (const g of ['CMGameDbClub', 'CMGameDbGeo', 'CMGameDbLink']) assert.ok(ctx[g], g);
  assert.deepStrictEqual(Object.keys(ctx.CMGameDbLink.F_PORTS).sort(), Object.keys(Link.F_PORTS).sort());
  assert.ok(Link.F_PORTS[0x00a400ac]);
});
