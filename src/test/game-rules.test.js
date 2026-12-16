// W1-J1: the rule-group settings step 007aff50 (game-rules-*.js) against
// the original, call by call.
//
// Fixture: a trace of the step in Unicorn (tools/game-oracle/w1j1_trace.py)
// in copy/game-oracle/w1j1/ (save-derived, not in git); skipped when it
// is absent. For each ported function, its calls in the trace (all of
// them, or a sample of hot ones) run from the state at the call's entry
// and must leave the original's state at its exit; callees that are not
// J1 ports replay their recorded effect (src/game/game-rules-replay.js).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const DIR = path.join(ROOT, 'copy', 'game-oracle', 'w1j1');
const STEP = path.join(DIR, 'step2.trace');
const MODS = ['game-rules-base', 'game-rules-settings', 'game-rules-transfer', 'game-rules-nations'];

function ports() {
  const out = {};
  for (const f of MODS) {
    const p = path.join(__dirname, '..', 'game', f + '.js');
    if (fs.existsSync(p)) Object.assign(out, require(p).SPEC);
  }
  // ports marked pending (missing pieces) are replayed from the trace
  for (const a of Object.keys(out)) if (out[a].pending) delete out[a];
  return out;
}

let tr = null;
function trace() {
  if (!tr) tr = require('../game/game-rules-replay.js').load(STEP);
  return tr;
}

const all = process.env.W1J1_ALL === '1';

test('J1 ports equal the original at their calls in the step trace', { skip: !fs.existsSync(STEP) && 'no ' + STEP }, () => {
  const RP = require('../game/game-rules-replay.js');
  const res = RP.check(trace(), ports(), { all });
  // every checked call of every port, the whole step 007aff50 included
  const bad = Object.entries(res).filter(([, r]) => r.ok !== r.checked)
    .map(([a, r]) => `${(+a).toString(16)}: ${r.checked - r.ok}/${r.checked} ${JSON.stringify(r.bad.slice(0, 2)).slice(0, 300)}`);
  assert.deepStrictEqual(bad, []);
  // every port that the step runs was checked at least once
  for (const [a, r] of Object.entries(res)) assert.ok(r.checked > 0, (+a).toString(16));
});

test('the J1 modules load as browser scripts', () => {
  const vm = require('vm');
  const ctx = vm.createContext({});
  for (const f of ['core/crt', ...MODS.map(x => 'game/' + x)]) {
    const p = path.join(__dirname, '..', f + '.js');
    if (fs.existsSync(p)) vm.runInContext(fs.readFileSync(p, 'utf8'), ctx, { filename: f });
  }
  for (const g of ['CMGameRulesBase', 'CMGameRulesSettings', 'CMGameRulesTransfer', 'CMGameRulesNations']) assert.ok(ctx[g], g);
  assert.strictEqual(Object.keys(ctx.CMGameRulesBase.PORTS).length, Object.keys(require('../game/game-rules-base.js').PORTS).length);
});
