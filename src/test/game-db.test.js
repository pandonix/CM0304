// W1-E: the database object pool, the table template and the small tables
// (src/game/game-db-pool.js, game-db-table.js, game-db-small.js) against the
// original, call by call and for each table's whole load step.
//
// Fixtures (copy/, save-derived, not in git; tests skip without them):
//   copy/game-oracle/w1e/<table>.trace  sampled call-level traces of each
//       small-table step (tools/game-oracle/w1e_trace.py), and targeted
//       variants (tools/game-oracle/w1e_cases.py);
//   copy/game-oracle/steps/222           the step snapshots (w1a_steps.py).
// Callees owned by other legs that are not ported yet run as the stand-ins
// of src/test/game-db-standins.js, checked against the same traces.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const T = require('./game-trace.js');
const GS = require('../game/game-state.js');
const { compare } = require('../game/game-cmp.js');
const Link = require('../game/game-db-link.js');
const { STAND_INS } = require('./game-db-standins.js');
const { spec } = require('./game-db-spec.js');

const ROOT = path.join(__dirname, '..', '..');
const W1E = path.join(ROOT, 'copy', 'game-oracle', 'w1e');
const STEPS = path.join(ROOT, 'copy', 'game-oracle', 'steps', '222');
const register = R => Link.register(R, STAND_INS);
const { checkCases } = require('./game-db-check.js');

const TRACES = fs.existsSync(W1E) ? fs.readdirSync(W1E).filter(f => f.endsWith('.trace')).sort()
  .map(f => [f.slice(0, -6), path.join(W1E, f)]) : [];
if (!TRACES.length) test('W1-E traces', { skip: 'no ' + W1E }, () => {});

for (const [name, file] of TRACES) {
  test(`E ports equal the original at every recorded call of trace ${name}`, () => {
    const meta = JSON.parse(fs.readFileSync(file.replace(/\.trace$/, '.json'), 'utf8'));
    const rf = file.replace(/\.trace$/, '.reads.json');
    const reads = fs.existsSync(rf) ? JSON.parse(fs.readFileSync(rf, 'utf8')) : null;
    const res = T.check(file, spec, register, { reads });
    const bad = Object.entries(res).filter(([, r]) => r.ok !== r.calls)
      .map(([a, r]) => `${(+a).toString(16)}: ${r.calls - r.ok}/${r.calls} ${JSON.stringify(r.bad.slice(0, 2))}`);
    assert.deepStrictEqual(bad, []);
    if (meta.rerun_differs) assert.deepStrictEqual(meta.rerun_differs, []);
    // every recorded call of a function with a port was run
    for (const [a, n] of Object.entries(meta.kept || meta.calls)) {
      if (spec[parseInt(a, 16)]) assert.strictEqual(res[parseInt(a, 16)] && res[parseInt(a, 16)].calls, n, a);
    }
  });
}

// Targeted calls (tools/game-oracle/w1e_cases.py): from the state at a
// recorded call's entry with the case's changes (version, a6, cut-off
// stream, buffer bytes), the port leaves what the original left
// (src/test/game-db-check.js).
const CASES = path.join(W1E, 'cases');
const CASE_FILES = fs.existsSync(CASES) ? fs.readdirSync(CASES).filter(f => f.endsWith('.cases')).sort() : [];
for (const f of CASE_FILES) {
  test(`targeted cases ${f}: the port leaves what the original left`, () => {
    const r = checkCases(path.join(CASES, f), register);
    assert.ok(r.calls > 0);
    assert.deepStrictEqual(r.bad, []);
  });
}

// Each small table's load step, from the step snapshot before it to the
// one after it: the JS gives the same state (game-cmp rules: heap blocks,
// allocator, .data; dead bytes too).
const SMALL_STEPS = {
  '00749b4d': 'pool (0071d440 at the start of 00749ae0)', '00749b69': 'the person holder (00791550)', '00749b82': 'emptying the tables (00740ef0)',
  '00749d29': 'AWARD', '00749ddb': 'CONTINENT', '00749df5': 'INJURY', '00749e19': 'MEDIA_SOURCE',
  '00749e33': 'LANGUAGE', '00749edc': 'REGION', '00749f1d': 'SPONSOR', '00749f51': 'STADIUM_CHANGE',
  '00749f6b': 'STAGE_NAME', '00749f9f': 'WEATHER', '00749fc3': 'PLAYER_TYPE', '0074a01e': 'PERSON_DATA',
  '0074a038': 'PLAYING_DATA', '0074a052': 'NON_PLAYING_DATA', '0074a06c': 'COMP_HISTORY',
  '0074a0bb': 'table 00748630 (empty in 222)', '0074a0d5': 'STARTING_INJURY', '0074a0f2': 'STARTING_CONFIDENCE',
  '0074a10f': 'table 00749200 (empty in 222)', '0074a12c': 'table 00749610 (empty in 222)',
};
const haveSteps = fs.existsSync(path.join(STEPS, 'index.json'));
const idx = haveSteps ? GS.stepIndex(STEPS).records : [];

function runStep(call) {
  const pre = idx.findIndex(r => r.kind === 'pre' && r.call === call);
  const post = idx.findIndex(r => r.kind === 'post' && r.pre === pre);
  const before = GS.replaySteps(STEPS, pre);
  const meta = before.meta;
  const esp = meta.esp - 4;                    // as at the callee's entry
  const R = T.runtimeAt(before, esp);
  register(R);
  const a = meta.args;
  const callee = parseInt(meta.callee, 16);
  const eax = (callee === 0x0071d440 || callee === 0x00791550) ? R.call(callee, meta.ecx, a[0]) : callee === 0x00740ef0 ? R.call(callee, meta.ecx)
    : R.call(callee, meta.ecx, a[0], a[1], a[2], a[3]);
  const after = GS.replaySteps(STEPS, post);
  return { R, eax, after, callee };
}

for (const [call, what] of Object.entries(SMALL_STEPS)) {
  test(`whole step ${call} (${what}) from its snapshot gives the next snapshot`, { skip: !haveSteps && 'no ' + STEPS }, () => {
    const { R, eax, after, callee } = runStep(call);
    if (callee === 0x0071d440 || callee === 0x00791550) assert.strictEqual(eax >>> 0, after.meta.eax >>> 0);
    else assert.strictEqual(eax & 0xff, after.meta.eax & 0xff);
    const got = GS.stateOf(R.m, R.env, after);
    const r = compare(after, got);
    assert.ok(r.equal, JSON.stringify(r.first.slice(0, 5)));
    assert.strictEqual(r.dead_bytes_differ, 0);
    const bad = GS.sameState(after, got).filter(x => x !== 'mem.stack' && x !== 'mem.teb');
    assert.deepStrictEqual(bad, []);
  });
}

// the browser globals: the modules loaded as plain scripts, in page order
test('the W1-E modules load as browser scripts (CMGameDbPool, CMGameDbTable, CMGameDbSmall, CMGameDbClear, CMGameDbHead, CMGameDbCrt, CMGameDbLink)', () => {
  const vm = require('vm');
  const ctx = vm.createContext({});
  for (const f of ['core/mem', 'core/string-pool', 'core/string-alloc', 'core/outer-strings', 'game/game-mem',
    'game/game-env', 'game/game-rt', 'game/game-stream', 'game/game-files', 'game/game-util', 'game/game-text', 'game/game-db-pool',
    'game/game-db-table', 'game/game-db-small', 'game/game-db-clear', 'game/game-db-head', 'game/game-db-crt', 'game/game-db-main', 'game/game-db-link']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', f + '.js'), 'utf8'), ctx, { filename: f });
  }
  for (const g of ['CMGameDbPool', 'CMGameDbTable', 'CMGameDbSmall', 'CMGameDbClear', 'CMGameDbHead', 'CMGameDbCrt', 'CMGameDbLink']) assert.ok(ctx[g], g);
  assert.deepStrictEqual(Object.keys(ctx.CMGameDbLink.E_PORTS).sort(), Object.keys(Link.E_PORTS).sort());
  assert.strictEqual(Object.keys(ctx.CMGameDbTable.INSTANCES).length, 20);
});
