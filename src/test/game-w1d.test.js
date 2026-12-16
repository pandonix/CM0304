// W1-D: streams, files and the .cm4 unpacker (src/game/game-stream.js,
// game-files.js, game-cm4.js) against the original, call by call and for
// the whole load step.
//
// Fixtures: traces of the original in Unicorn (tools/game-oracle/
// w1d_trace.py) in copy/game-oracle/w1d/ (save-derived, not in git);
// tests are skipped when they are absent. Each port runs from the state at
// every entry to its original in the trace and must leave the state the
// original left (src/test/game-trace.js says what is compared).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const T = require('./game-trace.js');
const GS = require('../game/game-state.js');
const { compare } = require('../game/game-cmp.js');
const Stream = require('../game/game-stream.js');
const Files = require('../game/game-files.js');
const Cm4 = require('../game/game-cm4.js');

const ROOT = path.join(__dirname, '..', '..');
const W1D = path.join(ROOT, 'copy', 'game-oracle', 'w1d');
const STEPS = path.join(ROOT, 'copy', 'game-oracle', 'steps', '222');
// 009740c0 (operator new: malloc, retried through a handler when it
// fails, which the stand-in malloc never does) is the runtime's newMem
const PORTS = Object.assign({ 0x009740c0: (R, _, n) => R.newMem(n) }, Stream.PORTS, Files.PORTS, Cm4.PORTS);
const register = R => R.register(PORTS);

const { spec } = require('./game-w1d-spec.js');

// the real step and its variants (tools/game-oracle/w1d_variants.py), and
// other load steps that open files
const TRACES = fs.existsSync(W1D) ? fs.readdirSync(W1D).filter(f => f.endsWith('.trace')).sort()
  .map(f => [f.slice(0, -6), path.join(W1D, f)]) : [['cm4', path.join(W1D, 'cm4.trace')]];
const { MEMORY_STATUS } = require('../game/game-env.js');

for (const [name, file] of TRACES) {
  test(`ports equal the original at every call of trace ${name}`, { skip: !fs.existsSync(file) && 'no ' + file }, () => {
    const meta = JSON.parse(fs.readFileSync(file.replace(/\.trace$/, '.json'), 'utf8'));
    const v = meta.variant || {};
    // a variant's free memory (outside the traced state)
    const hook = v.availPhysMb === undefined ? null : R => {
      R.globalMemoryStatus = p => MEMORY_STATUS.forEach((x, i) => R.m.w32(p + 4 * i, i === 3 ? v.availPhysMb * 2 ** 20 : x));
    };
    // read check, when the original's reads were recorded (w1d_readcheck.py)
    const rf = file.replace(/\.trace$/, '.reads.json');
    const reads = fs.existsSync(rf) ? JSON.parse(fs.readFileSync(rf, 'utf8')) : null;
    const res = T.check(file, spec, register, { hook, reads });
    const bad = Object.entries(res).filter(([, r]) => r.ok !== r.calls)
      .map(([a, r]) => `${(+a).toString(16)}: ${r.calls - r.ok}/${r.calls} ${JSON.stringify(r.bad.slice(0, 2))}`);
    assert.deepStrictEqual(bad, []);
    if (meta.rerun_differs) assert.deepStrictEqual(meta.rerun_differs, []);
    // every traced function that has a port was run at every call
    for (const [a, n] of Object.entries(meta.calls)) {
      if (spec[parseInt(a, 16)]) assert.strictEqual(res[parseInt(a, 16)].calls, n, a);
    }
  });
}

// The load step 0043bf63 (.cm4 unpack) from its pre record: the JS port
// gives the post record (game-cmp rules; files and overlay exactly).
const haveSteps = fs.existsSync(path.join(STEPS, 'index.json'));
test('the .cm4 step (0043bf63) from the step snapshot gives the next snapshot', { skip: !haveSteps && 'no ' + STEPS }, () => {
  const idx = GS.stepIndex(STEPS).records;
  const pre = idx.findIndex(r => r.kind === 'pre' && r.call === '0043bf63');
  const post = idx.findIndex(r => r.kind === 'post' && r.pre === pre);
  const before = GS.replaySteps(STEPS, pre);
  const meta = before.meta;
  const esp = meta.esp - 4;                    // as at the callee's entry
  const R = T.runtimeAt(before, esp);
  register(R);
  const a = meta.args;
  const eax = R.call(0x0099b730, meta.ecx, a[0], a[1], esp + 0xc, esp + 0x48);
  const after = GS.replaySteps(STEPS, post);
  assert.strictEqual(eax & 0xff, after.meta.eax & 0xff);
  const got = GS.stateOf(R.m, R.env, after);
  const r = compare(after, got);
  assert.ok(r.equal, JSON.stringify(r.first.slice(0, 5)));
  assert.strictEqual(r.dead_bytes_differ, 0);
  const bad = GS.sameState(after, got).filter(x => x !== 'mem.stack' && x !== 'mem.teb');
  assert.deepStrictEqual(bad, []);
  assert.ok(got.vfs.overlay.size > 100, 'members unpacked: ' + got.vfs.overlay.size);
});

// the browser globals: the modules loaded as plain scripts, in page order
test('the W1-D modules load as browser scripts (globals CMGameRt, CMGameStream, CMGameFiles, CMGameCm4)', () => {
  const vm = require('vm');
  const ctx = vm.createContext({});
  for (const f of ['core/mem', 'game/game-mem', 'game/game-env', 'game/game-rt', 'game/game-stream', 'game/game-files', 'game/game-cm4']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', f + '.js'), 'utf8'), ctx, { filename: f });
  }
  for (const g of ['CMGameRt', 'CMGameStream', 'CMGameFiles', 'CMGameCm4']) assert.ok(ctx[g], g);
  assert.strictEqual(typeof ctx.CMGameRt.Runtime, 'function');
  assert.strictEqual(Object.keys(ctx.CMGameCm4.PORTS).length, 5);
  assert.deepStrictEqual(Object.keys(ctx.CMGameStream.PORTS).sort(), Object.keys(Stream.PORTS).sort());
});
