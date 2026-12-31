// W1-H: the people table 00742a00 and the TEAM table 00746a40
// (src/game/game-db-people.js, game-db-team.js) against the original, for
// each table's whole load step.
//
// Fixtures (copy/, save-derived, not in git; tests skip without them):
//   copy/game-oracle/w1h/<name>.trace  sampled call-level traces of the two
//       H steps (tools/game-oracle/w1h_trace.py) and their read checks
//       (<name>.reads.json); targeted cases in w1h/cases
//       (tools/game-oracle/w1h_cases.py);
//   copy/game-oracle/steps/222  the step snapshots (w1a_steps.py).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const T = require('./game-trace.js');
const GS = require('../game/game-state.js');
const { compare } = require('../game/game-cmp.js');
const Link = require('../game/game-db-link.js');
const Load = require('../game/game-load.js');
const { spec } = require('./game-dbh-spec.js');

const ROOT = path.join(__dirname, '..', '..');
const STEPS = path.join(ROOT, 'copy', 'game-oracle', 'steps', '222');
// 00994c90 (GetTickCount, leg D) is a game-load.js port
const register = R => { R.register(Load.PORTS); Link.register(R); };
const W1H = path.join(ROOT, 'copy', 'game-oracle', 'w1h');

const TRACES = fs.existsSync(W1H) ? fs.readdirSync(W1H).filter(f => f.endsWith('.trace')).sort()
  .map(f => [f.slice(0, -6), path.join(W1H, f)]) : [];
if (!TRACES.length) test('W1-H traces', { skip: 'no traces in ' + W1H }, () => {});

for (const [name, file] of TRACES) {
  test(`H ports equal the original at every recorded call of trace ${name}`, () => {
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

// targeted cases (tools/game-oracle/w1h_cases.py)
const CASES = path.join(W1H, 'cases');
const CASE_FILES = fs.existsSync(CASES) ? fs.readdirSync(CASES).filter(f => f.endsWith('.cases')).sort() : [];
if (CASE_FILES.length) {
  const { checkCases } = require('./game-dbh-check.js');
  for (const f of CASE_FILES) {
    test(`targeted cases ${f}: the port leaves what the original left`, () => {
      const r = checkCases(path.join(CASES, f), register);
      assert.ok(r.calls > 0);
      assert.deepStrictEqual(r.bad, []);
    });
  }
}

const H_STEPS = { '00749f85': 'TEAM', '0074a004': 'people' };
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

test('whole step 00749f85 (TEAM) from its snapshot gives the next snapshot', { skip: !haveSteps && 'no ' + STEPS }, () => {
  const { eax, after, got, r } = runStep('00749f85');
  assert.strictEqual(eax & 0xff, after.meta.eax & 0xff);
  assert.ok(r.equal, JSON.stringify(r.first.slice(0, 5)));
  assert.strictEqual(r.dead_bytes_differ, 0);
  const bad = GS.sameState(after, got).filter(x => x !== 'mem.stack' && x !== 'mem.teb');
  assert.deepStrictEqual(bad, []);
});

test('whole step 0074a004 (people) from its snapshot gives the next snapshot', { skip: !haveSteps && 'no ' + STEPS }, () => {
  const { eax, after, got, r } = runStep('0074a004');
  assert.strictEqual(eax & 0xff, after.meta.eax & 0xff);
  assert.ok(r.equal, JSON.stringify(r.first.slice(0, 5)));
  assert.strictEqual(r.dead_bytes_differ, 0);
  const bad = GS.sameState(after, got).filter(x => x !== 'mem.stack' && x !== 'mem.teb');
  assert.deepStrictEqual(bad, []);
});

// Reverse checks: a fault planted in a port makes the whole step differ.
const wrap = (R, addr, f) => { const g = R.port(addr); R.register({ [addr]: (R2, ...a) => f(g, R2, ...a) }); };
const PLANTS = {
  // TEAM: the 7th TEAM_BASE read's first byte field off by one
  '00749f85': R => { let n = 0; wrap(R, 0x0074d760, (g, R2, o, ...a) => { const r = g(R2, o, ...a); if (n++ === 7) R2.m.w8(o + 0x24, R2.m.u8(o + 0x24) ^ 1); return r; }); },
  // people: the human manager's position rule (keyed objects) off by one bit
  '0074a004': R => { wrap(R, 0x006e1a80, (g, R2, o, ...a) => { const r = g(R2, o, ...a); R2.m.w8(o + 0x14, R2.m.u8(o + 0x14) ^ 1); return r; }); },
};
// people: the stack bytes the clause local starts from (the dword operator
// new saves) one bit off from the 41st contract read on
PLANTS['0074a004 stack'] = R => {
  let n = 0;
  wrap(R, 0x0078cdf0, (g, R2, o, ...a) => { if (n++ >= 40) R2.m.w8(R2.sp - 7, R2.m.u8(R2.sp - 7) ^ 1); return g(R2, o, ...a); });
};
for (const [call, plant] of Object.entries(PLANTS)) {
  test(`reverse check: a fault planted in step ${call} (${H_STEPS[call.split(' ')[0]]}) is reported`, { skip: !haveSteps && 'no ' + STEPS }, () => {
    const { r } = runStep(call.split(' ')[0], plant);
    assert.ok(!r.equal);
  });
}

// the browser globals: the modules loaded as plain scripts, in page order
test('the W1-H modules load as browser scripts (CMGameDbTeam, CMGameDbPeople) and register through CMGameDbLink', () => {
  const vm = require('vm');
  const ctx = vm.createContext({});
  for (const f of ['core/mem', 'core/string-pool', 'core/string-alloc', 'core/outer-strings', 'game/game-mem',
    'game/game-env', 'game/game-rt', 'game/game-stream', 'game/game-files', 'game/game-util', 'game/game-text',
    'core/crt', 'game/game-rules-base', 'game/game-matchday', 'game/game-matchday-b3', 'game/game-matchday-b4b', 'game/game-matchday-b5', 'game/game-matchday-b6', 'game/game-matchday-b4a', 'game/game-matchday-b7', 'game/game-day-lp', 'game/game-day-db', 'game/game-day-md1', 'game/game-day-md2', 'game/game-day-h1', 'game/game-day-fx', 'game/game-day-ma', 'game/game-day-cr', 'game/game-day-md3', 'game/game-day-mb', 'game/game-day-wg', 'game/game-day-wg2', 'game/game-day-hnp', 'game/game-day-ai1', 'game/game-day-news', 'game/game-day-szn', 'game/game-day-item', 'game/game-day-szn2', 'game/game-day-con', 'game/game-day-cdue', 'game/game-day-tof', 'game/game-day-shl', 'game/game-day-slr', 'game/game-day-sld', 'game/game-day-slv', 'game/game-day-src', 'game/game-day-sco', 'game/game-day-cde', 'game/game-day-ctr', 'game/game-day-val', 'game/game-day-wag', 'game/game-day-shn', 'game/game-day-prw', 'game/game-day-med', 'game/game-day-mor', 'game/game-day-cwg', 'game/game-day-ask', 'game/game-day-trn', 'game/game-day-slt', 'game/game-day-cdy', 'game/game-day-mov', 'game/game-day-sm1', 'game/game-day-sm2', 'game/game-day-qkm', 'game/game-day-clb', 'game/game-day-fin', 'game/game-day-tr2', 'game/game-day-mdx', 'game/game-day-d22', 'game/game-day-tre', 'game/game-day-s07', 'game/game-day-m22', 'game/game-day-s08', 'game/game-day-s10', 'game/game-day-s09', 'game/game-day-s11', 'game/game-day-r4', 'game/game-new-br', 'game/game-new-n9', 'game/game-new-n3', 'game/game-new-n8', 'game/game-new-n11', 'game/game-new-n2', 'game/game-new-n5', 'game/game-new-n10', 'game/game-new-n1', 'game/game-new-n12', 'game/game-new-n4', 'game/game-new-n7', 'game/game-day-sea', 'game/game-day-se2', 'game/game-day-se3', 'game/game-day-yr1', 'game/game-day-yr2', 'game/game-day-wa1', 'game/game-day-wa2', 'game/game-day-wa3', 'game/game-day-wa4', 'game/game-day-lin', 'game/game-day-hum', 'game/game-day-msg', 'game/game-day-use', 'game/game-day-txt', 'game/game-day-tx2', 'game/game-new-n6', 'game/game-load', 'game/game-db-pool', 'game/game-db-table', 'game/game-db-small', 'game/game-db-clear',
    'game/game-db-head', 'game/game-db-crt', 'game/game-db-club', 'game/game-db-geo', 'game/game-db-team',
    'game/game-db-people', 'game/game-db-link']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', f + '.js'), 'utf8'), ctx, { filename: f });
  }
  for (const g of ['CMGameDbTeam', 'CMGameDbPeople', 'CMGameDbLink']) assert.ok(ctx[g], g);
  assert.deepStrictEqual(Object.keys(ctx.CMGameDbLink.H_PORTS).sort(), Object.keys(Link.H_PORTS).sort());
  assert.ok(Link.H_PORTS[0x00742a00] && Link.H_PORTS[0x00746a40]);
});
