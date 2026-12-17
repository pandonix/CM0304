// W1-H: the people table 00742a00 and the TEAM table 00746a40
// (src/game/game-db-people.js, game-db-team.js) against the original, for
// each table's whole load step.
//
// Fixtures (copy/, save-derived, not in git; tests skip without them):
//   copy/game-oracle/steps/222  the step snapshots (w1a_steps.py).
// Call-level traces (w1h_trace.py) are for the next relay.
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

const ROOT = path.join(__dirname, '..', '..');
const STEPS = path.join(ROOT, 'copy', 'game-oracle', 'steps', '222');
// 00994c90 (GetTickCount, leg D) is a game-load.js port
const register = R => { R.register(Load.PORTS); Link.register(R); };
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

// The people step stops at the human manager's keyed objects (0099be20's
// registry factories and their reads), not ported in the first relay.
test('whole step 0074a004 (people) from its snapshot gives the next snapshot',
  { skip: !haveSteps && 'no ' + STEPS, todo: 'keyed objects of 0099be20 not ported (W1-H relay 2)' }, () => {
    const { eax, after, r } = runStep('0074a004');
    assert.strictEqual(eax & 0xff, after.meta.eax & 0xff);
    assert.ok(r.equal);
  });

// Reverse checks: a fault planted in a port makes the whole step differ.
const wrap = (R, addr, f) => { const g = R.port(addr); R.register({ [addr]: (R2, ...a) => f(g, R2, ...a) }); };
const PLANTS = {
  // TEAM: the 7th TEAM_BASE read's first byte field off by one
  '00749f85': R => { let n = 0; wrap(R, 0x0074d760, (g, R2, o, ...a) => { const r = g(R2, o, ...a); if (n++ === 7) R2.m.w8(o + 0x24, R2.m.u8(o + 0x24) ^ 1); return r; }); },
};
for (const [call, plant] of Object.entries(PLANTS)) {
  test(`reverse check: a fault planted in step ${call} (${H_STEPS[call]}) is reported`, { skip: !haveSteps && 'no ' + STEPS }, () => {
    const { r } = runStep(call, plant);
    assert.ok(!r.equal);
  });
}

// the browser globals: the modules loaded as plain scripts, in page order
test('the W1-H modules load as browser scripts (CMGameDbTeam, CMGameDbPeople) and register through CMGameDbLink', () => {
  const vm = require('vm');
  const ctx = vm.createContext({});
  for (const f of ['core/mem', 'core/string-pool', 'core/string-alloc', 'core/outer-strings', 'game/game-mem',
    'game/game-env', 'game/game-rt', 'game/game-stream', 'game/game-files', 'game/game-util', 'game/game-text',
    'game/game-load', 'game/game-db-pool', 'game/game-db-table', 'game/game-db-small', 'game/game-db-clear',
    'game/game-db-head', 'game/game-db-crt', 'game/game-db-club', 'game/game-db-geo', 'game/game-db-team',
    'game/game-db-people', 'game/game-db-link']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', f + '.js'), 'utf8'), ctx, { filename: f });
  }
  for (const g of ['CMGameDbTeam', 'CMGameDbPeople', 'CMGameDbLink']) assert.ok(ctx[g], g);
  assert.deepStrictEqual(Object.keys(ctx.CMGameDbLink.H_PORTS).sort(), Object.keys(Link.H_PORTS).sort());
  assert.ok(Link.H_PORTS[0x00742a00] && Link.H_PORTS[0x00746a40]);
});
