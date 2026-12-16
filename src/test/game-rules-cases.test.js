// W1-J1: the J1 ports against targeted cases of the original
// (tools/game-oracle/w1j1_cases.py: one call of a J1 function run in
// Unicorn from a changed state, e.g. another year at a year gate, or a
// state that takes a branch the step does not). Every call of every port
// in each case trace is checked as in game-rules.test.js
// (src/game/game-rules-replay.js). Fixtures in copy/game-oracle/w1j1/cases/
// (save-derived, not in git); skipped when absent.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const DIR = path.join(ROOT, 'copy', 'game-oracle', 'w1j1', 'cases');
const MODS = ['game-rules-base', 'game-rules-settings', 'game-rules-transfer', 'game-rules-nations'];

function ports() {
  const out = {};
  for (const f of MODS) Object.assign(out, require(path.join(__dirname, '..', 'game', f + '.js')).SPEC);
  for (const a of Object.keys(out)) if (out[a].pending) delete out[a];
  return out;
}

// only the cases w1j1_cases.py still defines (a dropped case's files may
// stay in the fixture folder)
const defined = new Set([...fs.readFileSync(path.join(ROOT, 'tools', 'game-oracle', 'w1j1_cases.py'), 'utf8')
  .matchAll(/^ {4}'([\w-]+)': \(/gm)].map(x => x[1]));
const cases = fs.existsSync(DIR)
  ? fs.readdirSync(DIR).filter(f => f.endsWith('.trace') && defined.has(f.replace(/\.trace$/, ''))).sort() : [];

for (const f of cases) {
  test(`J1 case ${f}`, () => {
    const RP = require('../game/game-rules-replay.js');
    const meta = JSON.parse(fs.readFileSync(path.join(DIR, f.replace(/\.trace$/, '.json')), 'utf8'));
    const tr = RP.load(path.join(DIR, f));
    const p = ports();
    // every call; a whole-step case (tens of thousands of calls) the
    // sample of game-rules.test.js
    const res = RP.check(tr, p, { all: tr.blobs.length < 20000 });
    const bad = Object.entries(res).filter(([, r]) => r.ok !== r.checked)
      .map(([a, r]) => `${(+a).toString(16)}: ${r.checked - r.ok}/${r.checked} ${JSON.stringify(r.bad.slice(0, 2)).slice(0, 300)}`);
    assert.deepStrictEqual(bad, []);
    // the case's own function was run and checked
    const fn = parseInt(meta.function, 16);
    assert.ok(res[fn] && res[fn].checked > 0, meta.function);
  });
}

test('J1 cases present', { skip: !fs.existsSync(DIR) && 'no ' + DIR }, () => {
  assert.ok(cases.length > 0);
});
