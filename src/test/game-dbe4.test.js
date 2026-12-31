// W1-E4: the database load 00749ae0 (src/game/game-db-main.js) against the
// original, by whole steps (decision G5): the link pass 0074a1fb (007350f0),
// the fixed-id pass 0074a292 (0072fec0), the progress callback (00437c70),
// the load's first pass 0043ca92 (skip set: the counter only) and the whole
// DATABASE step 0043c34d (every leg's table steps, pl_hist, the person
// languages, the link pass, the language indices, the human manager's
// defaults 00790b10 with its random draw, the fixed ids and the language).
//
// Fixtures (copy/, save-derived, not in git; the tests skip without them):
// copy/game-oracle/steps/222, the step snapshots (w1a_steps.py). Each test
// replays the snapshots it needs on its own, so that one process holds at
// most two states at a time.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const T = require('./game-trace.js');
const GS = require('../game/game-state.js');
const { compare } = require('../game/game-cmp.js');
const { register } = require('./game-dbe4-spec.js');

const ROOT = path.join(__dirname, '..', '..');
const STEPS = path.join(ROOT, 'copy', 'game-oracle', 'steps', '222');
const haveSteps = fs.existsSync(path.join(STEPS, 'index.json'));
const idx = haveSteps ? GS.stepIndex(STEPS).records : [];
const SKIP = !haveSteps && 'no ' + STEPS;

function runStep(call, plant) {
  const pre = idx.findIndex(r => r.kind === 'pre' && r.call === call);
  const post = idx.findIndex(r => r.kind === 'post' && r.pre === pre);
  let R, eax, meta;
  {
    const before = GS.replaySteps(STEPS, pre);
    meta = before.meta;
    R = T.runtimeAt(before, meta.esp - 4);
  }
  register(R);
  if (plant) plant(R);
  const a = meta.args;
  eax = R.call(parseInt(meta.callee, 16), meta.ecx, a[0], a[1], a[2], a[3], a[4], a[5]);
  const after = GS.replaySteps(STEPS, post);
  const got = GS.stateOf(R.m, R.env, after);
  const r = compare(after, got);
  const bad = r.equal ? GS.sameState(after, got).filter(x => x !== 'mem.stack' && x !== 'mem.teb') : null;
  return { eax, want: after.meta.eax, r, bad };
}

const E4_STEPS = {
  '00749ced': 'progress callback',
  '0074a1fb': 'link pass',
  '0074a292': 'fixed-id pass',
  '0043ca92': 'database load, first pass (skip)',
  '0043c34d': 'DATABASE: the whole database load',
};
for (const [call, what] of Object.entries(E4_STEPS)) {
  test(`whole step ${call} (${what}) from its snapshot gives the next snapshot`, { skip: SKIP }, () => {
    const { eax, want, r, bad } = runStep(call);
    assert.strictEqual(eax & 0xff, want & 0xff);
    assert.ok(r.equal, JSON.stringify((r.first || []).slice(0, 5)));
    assert.strictEqual(r.dead_bytes_differ, 0);
    assert.deepStrictEqual(bad, []);
  });
}

// Reverse checks: a fault planted in a port makes the step differ.
const wrap = (R, addr, f) => { const g = R.port(addr); R.register({ [addr]: (R2, ...a) => f(g, R2, ...a) }); };
const PLANTS = {
  // link pass: the 5000th resolved PERSON_NAME-table index (00731980) one off
  '0074a1fb': R => {
    let n = 0;
    wrap(R, 0x00731980, (g, R2, db, slot) => {
      if (n++ === 5000) R2.m.w32(slot, R2.m.u32(slot) + 1);
      return g(R2, db, slot);
    });
  },
  // fixed-id pass: the result is not the end marker
  '0074a292': R => { wrap(R, 0x0072fec0, (g, R2, db) => { g(R2, db); return 0x100; }); },
  // the whole load: the human manager's first default word one off
  // (00790b10 has no snapshot of its own)
  '0043c34d': R => { wrap(R, 0x00790b10, (g, R2, o) => { const r = g(R2, o); R2.m.w16(o + 0xa, 0x9c5); return r; }); },
  // the whole load: the random draw of 00761600 one higher
  '0043c34d rng': R => { wrap(R, 0x00982720, (g, R2, ...a) => g(R2, ...a) + 1); },
  // the whole load: the link pass skips its fourth table (+0x18; the last
  // one, +0x88, has no records in save 222, so skipping it changes nothing)
  '0043c34d link': R => {
    let n = 0;
    wrap(R, 0x0072ca20, (g, R2, ...a) => (++n === 4 ? 1 : g(R2, ...a)));
  },
  // the whole load: 00749ae0 skips pl_hist (as with its third argument 0)
  '0043c34d plhist': R => { wrap(R, 0x007303c0, () => 1); },
};
for (const [key, plant] of Object.entries(PLANTS)) {
  const call = key.split(' ')[0];
  test(`reverse check: a fault planted in step ${key} (${E4_STEPS[call]}) is reported`, { skip: SKIP }, () => {
    const { eax, want, r } = runStep(call, plant);
    assert.ok(!r.equal || (eax & 0xff) !== (want & 0xff));
  });
}

// the browser globals: the module loaded as a plain script, in page order
test('the W1-E4 module loads as a browser script (CMGameDbMain) and registers through CMGameDbLink', () => {
  const vm = require('vm');
  const Link = require('../game/game-db-link.js');
  const ctx = vm.createContext({});
  for (const f of ['core/mem', 'core/string-pool', 'core/string-alloc', 'core/outer-strings', 'game/game-mem',
    'game/game-env', 'game/game-rt', 'game/game-stream', 'game/game-files', 'game/game-util', 'game/game-text',
    'core/crt', 'game/game-rules-base', 'game/game-matchday', 'game/game-matchday-b3', 'game/game-matchday-b4b', 'game/game-matchday-b5', 'game/game-matchday-b6', 'game/game-matchday-b4a', 'game/game-matchday-b7', 'game/game-day-lp', 'game/game-day-db', 'game/game-day-md1', 'game/game-day-md2', 'game/game-day-h1', 'game/game-day-fx', 'game/game-day-ma', 'game/game-day-cr', 'game/game-day-md3', 'game/game-day-mb', 'game/game-day-wg', 'game/game-day-wg2', 'game/game-day-hnp', 'game/game-day-ai1', 'game/game-day-news', 'game/game-day-szn', 'game/game-day-item', 'game/game-day-szn2', 'game/game-day-con', 'game/game-day-cdue', 'game/game-day-tof', 'game/game-day-shl', 'game/game-day-slr', 'game/game-day-sld', 'game/game-day-slv', 'game/game-day-src', 'game/game-day-sco', 'game/game-day-cde', 'game/game-day-ctr', 'game/game-day-val', 'game/game-day-wag', 'game/game-day-shn', 'game/game-day-prw', 'game/game-day-med', 'game/game-day-mor', 'game/game-day-cwg', 'game/game-day-ask', 'game/game-day-trn', 'game/game-day-slt', 'game/game-day-cdy', 'game/game-day-mov', 'game/game-day-sm1', 'game/game-day-sm2', 'game/game-day-qkm', 'game/game-day-clb', 'game/game-day-fin', 'game/game-day-tr2', 'game/game-day-mdx', 'game/game-day-d22', 'game/game-day-tre', 'game/game-day-s07', 'game/game-day-m22', 'game/game-day-s08', 'game/game-day-s10', 'game/game-day-s09', 'game/game-day-s11', 'game/game-day-r4', 'game/game-new-br', 'game/game-new-n9', 'game/game-new-n3', 'game/game-new-n8', 'game/game-new-n11', 'game/game-new-n2', 'game/game-new-n5', 'game/game-new-n10', 'game/game-new-n1', 'game/game-new-n12', 'game/game-new-n4', 'game/game-new-n7', 'game/game-day-sea', 'game/game-day-se2', 'game/game-day-se3', 'game/game-day-yr1', 'game/game-day-yr2', 'game/game-day-wa1', 'game/game-day-wa2', 'game/game-day-wa3', 'game/game-day-wa4', 'game/game-day-lin', 'game/game-day-hum', 'game/game-day-msg', 'game/game-day-use', 'game/game-day-txt', 'game/game-day-tx2', 'game/game-new-n6', 'game/game-load', 'game/game-db-pool', 'game/game-db-table', 'game/game-db-small', 'game/game-db-clear',
    'game/game-db-head', 'game/game-db-crt', 'game/game-db-club', 'game/game-db-geo', 'game/game-db-team',
    'game/game-db-people', 'game/game-db-lang', 'game/game-db-names', 'game/game-db-main', 'game/game-db-link']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', f + '.js'), 'utf8'), ctx, { filename: f });
  }
  for (const g of ['CMGameDbMain', 'CMGameDbNames', 'CMGameDbLink']) assert.ok(ctx[g], g);
  assert.deepStrictEqual(Object.keys(ctx.CMGameDbLink.E_PORTS).sort(), Object.keys(Link.E_PORTS).sort());
  assert.deepStrictEqual(Object.keys(ctx.CMGameDbLink.G_PORTS).sort(), Object.keys(Link.G_PORTS).sort());
  assert.ok(Link.E_PORTS[0x00749ae0] && Link.E_PORTS[0x007350f0] && Link.E_PORTS[0x0072fec0]);
});
