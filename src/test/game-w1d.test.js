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
const Util = require('../game/game-util.js');
const Load = require('../game/game-load.js');
const Folders = require('../game/game-folders.js');
const GT = require('../game/game-text.js');

const ROOT = path.join(__dirname, '..', '..');
const W1D = path.join(ROOT, 'copy', 'game-oracle', 'w1d');
const STEPS = path.join(ROOT, 'copy', 'game-oracle', 'steps', '222');
// 009740c0 (operator new: malloc, retried through a handler when it
// fails, which the stand-in malloc never does) is the runtime's newMem
// W1-C's text ports (callees of the load's reads) in the runtime's shape
const PORTS = Object.assign({ 0x009740c0: (R, _, n) => R.newMem(n) }, Load.textPorts(GT), Stream.PORTS, Files.PORTS,
  Cm4.PORTS, Util.PORTS, Folders.PORTS, Load.PORTS);
const register = R => R.register(PORTS);

const { spec } = require('./game-w1d-spec.js');

// a call that stops at a callee of another leg that is not ported yet (in
// the whole-load trace: destructors, container clears, J1's weekday) is
// not the port's fault: counted apart, and every such callee must be
// outside this leg's ledger
const D_ROWS = new Set(fs.readFileSync(path.join(__dirname, '../../tools/game-oracle/ledger-w1d.tsv'), 'utf8')
  .split('\n').map(l => l.split('\t')[0]).filter(a => /^[0-9a-f]{8}$/.test(a)).map(a => parseInt(a, 16)));
const foreignCallee = why => {
  const m = /^0x([0-9a-f]{8}) not ported$/.exec(why);
  return !!m && !D_ROWS.has(parseInt(m[1], 16));
};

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
    const res = T.check(file, spec, register, { hook, reads, tolerate: foreignCallee });
    const bad = Object.entries(res).filter(([, r]) => r.ok + (r.foreign || 0) !== r.calls)
      .map(([a, r]) => `${(+a).toString(16)}: ${r.calls - r.ok}/${r.calls} ${JSON.stringify(r.bad.slice(0, 2))}`);
    assert.deepStrictEqual(bad, []);
    const foreign = Object.entries(res).filter(([, r]) => r.foreign).map(([a, r]) => `${(+a).toString(16)} ${r.foreign}/${r.calls}`);
    if (foreign.length) console.log(`# ${name}: calls stopped at another leg's unported callee: ${foreign.join(', ')}`);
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

// W1-D2: GAME:load's own steps that use only W1-D's ports (and W1-C's),
// each from its pre record to its post record (game-cmp rules): the
// progress report 00437d30, the temp folder clean-up 0043ac70, the save
// summary read 00435ec0, the registry write 00994f90 (it stops before the
// registry: no product record in the oracle), the match day set-up 0061c970
// (no fixtures on the load date). [callee, arguments, al only]
for (const [callee, argc, al] of [['00437d30', 4, false], ['0043ac70', 1, false], ['00435ec0', 1, true], ['00994f90', 3, true], ['0061c970', 0, true]]) {
  test(`the GAME:load step ${callee} from the step snapshot gives the next snapshot`, { skip: !haveSteps && 'no ' + STEPS }, () => {
    const idx = GS.stepIndex(STEPS).records;
    const pres = idx.map((r, i) => [r, i]).filter(([r]) => r.kind === 'pre' && r.callee === callee && r.func === '0043bb30');
    assert.ok(pres.length > 0);
    for (const [, pre] of pres) {
      const post = idx.findIndex(r => r.kind === 'post' && r.pre === pre);
      const before = GS.replaySteps(STEPS, pre);
      const meta = before.meta;
      const R = T.runtimeAt(before, meta.esp - 4);
      register(R);
      const eax = R.call(parseInt(callee, 16), meta.ecx, ...meta.args.slice(0, argc));
      const after = GS.replaySteps(STEPS, post);
      if (al) assert.strictEqual(eax & 0xff, after.meta.eax & 0xff);
      const got = GS.stateOf(R.m, R.env, after);
      const r = compare(after, got);
      assert.ok(r.equal, JSON.stringify(r.first.slice(0, 5)));
      assert.strictEqual(r.dead_bytes_differ, 0);
      const bad = GS.sameState(after, got).filter(x => x !== 'mem.stack' && x !== 'mem.teb');
      assert.deepStrictEqual(bad, []);
      // the caller's stack above the arguments (GAME:load's frame, where
      // the summary and the strings live) as the original left it
      const argEnd = meta.esp + 4 * argc;
      assert.deepStrictEqual(T.diffState(R, after, argEnd).filter(x => x.startsWith('caller stack')), []);
    }
  });
}

// the browser globals: the modules loaded as plain scripts, in page order
test('the W1-D modules load as browser scripts (globals CMGameRt, CMGameStream, CMGameFiles, CMGameCm4, CMGameUtil, CMGameFolders, CMGameLoad)', () => {
  const vm = require('vm');
  const ctx = vm.createContext({});
  for (const f of ['core/mem', 'game/game-mem', 'game/game-env', 'game/game-rt', 'game/game-stream', 'game/game-files', 'game/game-cm4',
    'game/game-util', 'game/game-folders', 'core/crt', 'game/game-rules-base', 'game/game-matchday', 'game/game-matchday-b3', 'game/game-matchday-b4b', 'game/game-matchday-b5', 'game/game-matchday-b6', 'game/game-matchday-b4a', 'game/game-matchday-b7', 'game/game-day-lp', 'game/game-day-db', 'game/game-day-md1', 'game/game-day-md2', 'game/game-day-h1', 'game/game-day-fx', 'game/game-day-ma', 'game/game-day-cr', 'game/game-day-md3', 'game/game-day-mb', 'game/game-day-wg', 'game/game-day-wg2', 'game/game-day-hnp', 'game/game-day-ai1', 'game/game-day-news', 'game/game-day-szn', 'game/game-day-item', 'game/game-day-szn2', 'game/game-day-con', 'game/game-day-cdue', 'game/game-day-tof', 'game/game-day-shl', 'game/game-day-slr', 'game/game-day-sld', 'game/game-day-slv', 'game/game-day-src', 'game/game-day-sco', 'game/game-day-cde', 'game/game-day-ctr', 'game/game-day-val', 'game/game-day-wag', 'game/game-day-shn', 'game/game-day-prw', 'game/game-day-med', 'game/game-day-mor', 'game/game-day-cwg', 'game/game-day-ask', 'game/game-day-trn', 'game/game-day-slt', 'game/game-day-cdy', 'game/game-day-mov', 'game/game-day-sm1', 'game/game-day-sm2', 'game/game-day-qkm', 'game/game-day-clb', 'game/game-day-fin', 'game/game-day-tr2', 'game/game-day-mdx', 'game/game-day-d22', 'game/game-day-tre', 'game/game-day-s07', 'game/game-day-m22', 'game/game-day-s08', 'game/game-day-s10', 'game/game-day-s09', 'game/game-day-s11', 'game/game-day-r4', 'game/game-new-br', 'game/game-new-n9', 'game/game-new-n3', 'game/game-new-n8', 'game/game-new-n11', 'game/game-new-n2', 'game/game-new-n5', 'game/game-new-n10', 'game/game-new-n1', 'game/game-new-n12', 'game/game-new-n4', 'game/game-new-n7', 'game/game-day-sea', 'game/game-day-se2', 'game/game-day-se3', 'game/game-day-yr1', 'game/game-day-yr2', 'game/game-day-wa1', 'game/game-day-wa2', 'game/game-day-wa3', 'game/game-day-wa4', 'game/game-day-lin', 'game/game-day-hum', 'game/game-day-msg', 'game/game-day-use', 'game/game-day-txt', 'game/game-day-tx2', 'game/game-new-n6', 'game/game-load']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', f + '.js'), 'utf8'), ctx, { filename: f });
  }
  for (const g of ['CMGameRt', 'CMGameStream', 'CMGameFiles', 'CMGameCm4', 'CMGameUtil', 'CMGameFolders', 'CMGameLoad']) assert.ok(ctx[g], g);
  for (const [g, mod] of [['CMGameUtil', Util], ['CMGameFolders', Folders], ['CMGameLoad', Load]]) {
    assert.deepStrictEqual(Object.keys(ctx[g].PORTS).sort(), Object.keys(mod.PORTS).sort(), g);
  }
  assert.strictEqual(typeof ctx.CMGameRt.Runtime, 'function');
  assert.strictEqual(Object.keys(ctx.CMGameCm4.PORTS).length, 5);
  assert.deepStrictEqual(Object.keys(ctx.CMGameStream.PORTS).sort(), Object.keys(Stream.PORTS).sort());
});
