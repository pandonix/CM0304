// W1-C: the text and string ports on the whole-game memory, against the
// original's own calls in the real start-up and load (records of
// tools/game-oracle/w1c_trace.py in copy/game-oracle/w1c/222/; skipped
// when they are absent). See src/game/game-text-fixtures.js for what is
// compared.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const GT = require('../game/game-text.js');
const SA = require('../core/string-alloc.js');
const F = require('../game/game-text-fixtures.js');

const have = F.available('222');
const why = have ? false : 'copy/game-oracle/w1c/222 not present (run tools/game-oracle/w1c_trace.py)';

test('CRT helpers of 0048c9c0 and the setup hook', () => {
  assert.strictEqual(GT.towlower(0x41), 0x61);
  assert.strictEqual(GT.towlower(0x5a), 0x7a);
  assert.strictEqual(GT.towlower(0x40), 0x40);
  assert.strictEqual(GT.towlower(0x5b), 0x5b);
  assert.strictEqual(GT.towlower(0xc0), 0xc0);          // "C" locale: A-Z only
  assert.strictEqual(GT.towlower(0x10041), 0x61);         // the stand-in looks at the low 16 bits only
  assert.strictEqual(SA.stringSetup, GT.setup);
});

test('browser globals: game-text.js loads without require', () => {
  const ctx = { console };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  for (const f of ['core/crt.js', 'core/string-pool.js', 'core/string-alloc.js', 'core/outer-strings.js', 'game/game-text.js']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', f), 'utf8'), ctx, { filename: f });
  }
  assert.ok(ctx.CMGameText && typeof ctx.CMGameText.rawRead === 'function');
  assert.strictEqual(ctx.CMStringAlloc.stringSetup, ctx.CMGameText.setup);
});

// every kept call of the real run, each port against the original
let all = null;
function replayAll() {
  if (!all) all = F.replay('222');
  return all;
}

test('every recorded text call: the port matches the original (start-up and load)', { skip: why, timeout: 1800000 }, () => {
  const r = replayAll();
  const lines = Object.entries(r.byFunc).sort().map(([f, x]) => `${f} ${x.ok}/${x.calls}`);
  console.log(`# calls ${r.calls}, ok ${r.ok}\n# ` + lines.join('\n# '));
  for (const x of r.failed.slice(0, 20)) console.log(`# FAIL ${x.func} #${x.ord} ${x.ctx}: ${x.problems.join('; ')}`);
  assert.ok(r.calls > 0);
  assert.strictEqual(r.failed.length, 0);
});

for (const set of ['222-cases', '222-cases-b']) {
  const have2 = F.available(set);
  test(`targeted cases (${set}): the port matches the original`, { skip: have2 ? false : `copy/game-oracle/w1c/${set} not present (run tools/game-oracle/w1c_cases.py)`, timeout: 600000 }, () => {
    const r = F.replay(set);
    for (const x of r.failed.slice(0, 20)) console.log(`# FAIL ${x.func} #${x.ord}: ${x.problems.join('; ')}`);
    assert.ok(r.calls > 0);
    assert.strictEqual(r.failed.length, 0);
  });
}

test('GAME:load: every top-level text call of the load step itself matches', { skip: why, timeout: 1800000 }, () => {
  const idx = F.index('222').records.filter(x => x.kind === 'pre' && x.ctx === 'GAME:load');
  const r = replayAll();
  const failed = r.failed.filter(x => x.ctx === 'GAME:load');
  console.log(`# GAME:load calls ${idx.length}, failed ${failed.length}`);
  assert.ok(idx.length > 0);
  assert.strictEqual(failed.length, 0);
});

// Reverse controls: a planted error in a port must be reported, and only
// in calls that reach it.
test('reverse control: planted errors are reported', { skip: why, timeout: 1800000 }, () => {
  const plants = {
    // one unit too many lower-cased (a space no longer ends the code)
    0x0048c9c0: (orig) => (m, c, a, x) => { const r = orig(m, c, a, x); m.w16(c + 0xc, 0x7a); return r; },
    // RAW_STRING read clears the high byte of the node's reference count
    // (a change only where the count is 256 or more)
    0x0097f010: (orig) => (m, c, a, x) => { const r = orig(m, c, a, x); m.w8(m.u32(c + 4) + 1, 0); return r; },
    // the wide setter miscounts the small pool's units
    0x0097cc10: (orig) => (m, c, a, x) => { orig(m, c, a, x); const p = m.u32(0x00d4bd14); m.w32(p + 0x5020, m.u32(p + 0x5020) + 1); },
  };
  for (const [f, plant] of Object.entries(plants)) {
    const orig = GT.PORTS[f];
    GT.PORTS[f] = plant(orig);
    let r;
    try {
      r = F.replay('222', { filter: meta => parseInt(meta.func, 16) === Number(f) });
    } finally {
      GT.PORTS[f] = orig;
    }
    console.log(`# planted in ${Number(f).toString(16)}: ${r.failed.length}/${r.calls} reported`);
    if (r.calls > 0) assert.ok(r.failed.length > 0, `planted error in ${Number(f).toString(16)} not reported`);
  }
  // the unplanted ports of one function: none reported
  const clean = F.replay('222', { filter: meta => meta.func === '0048c9c0' });
  assert.strictEqual(clean.failed.length, 0);
});
