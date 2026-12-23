// W2-FX: the fixture's crowd function 007b31a0 and its callees
// (src/game/game-day-fx.js; docs/game-day.md, W2-FX) against the original:
//  - the four play_fixture steps of save 222's day (0061be04/0061a7e0) get
//    past 007b31a0: each is ok, or stops at a function that is not here;
//  - each call of 007b31a0 inside those steps, and variants of it with an
//    input changed, as the original ran them
//    (tools/game-oracle/w2fx_cases.py), give 0 differences and the
//    original's eax when our port runs from the same state;
//  - a fault planted on the path the day takes is reported.
// Heavy (one replay of the day's records up to the last step, the steps,
// the cases; about a minute, 1.4 GB): run it alone through heavy.sh.
// Skipped without the save-derived records (copy/, not in git).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const SRC = path.join(ROOT, 'src');
const W2S = require(path.join(ROOT, 'tools', 'game-oracle', 'w2s_steps.js'));
const W1S = require(path.join(ROOT, 'tools', 'game-oracle', 'w1s_steps.js'));
const T = require('./game-trace.js');
const GS = require('../game/game-state.js');
const { compare } = require('../game/game-cmp.js');
const FX = require('../game/game-day-fx.js');
const DIR = path.join(W2S.STEPS_DIR, '222');
const CDIR = path.join(ROOT, 'copy', 'game-oracle', 'w2fx');
const skip = !fs.existsSync(path.join(DIR, 'index.json')) && 'no ' + DIR;
const cskip = skip || (!fs.existsSync(path.join(CDIR, 'index.json')) && 'no ' + CDIR);
const FUNC = 0x007b31a0;
const ADDRS = [0x00414590, 0x00423240, 0x00423290, 0x004232e0, 0x0074d3d0, 0x0074ec30, 0x00752d10, 0x007558c0, 0x00755a80,
  0x007b2350, 0x007b25c0, FUNC, 0x007bb850, 0x00977160];

test('game-day-fx.js: every port has a SPEC entry', () => {
  assert.deepStrictEqual(Object.keys(FX.PORTS).filter(a => !FX.SPEC[a]), []);
  assert.deepStrictEqual(Object.keys(FX.PORTS).map(Number).sort((a, b) => a - b), ADDRS);
});

test('_ftol: toward zero, low dword', () => {
  assert.deepStrictEqual([2.9, -2.9, 0, -0.5, 2147483648, -2147483649, NaN, 1e300].map(FX.ftol),
    [2, -2, 0, 0, -2147483648, 2147483647, 0, 0]);
});

test('save 222: the play_fixture steps get past 007b31a0', { skip }, () => {
  const res = W2S.runSave('222', { only: new Set(['0061a7e0']) });
  assert.deepStrictEqual(res.rows.map(r => `${r.call}/${r.callee} @${r.n}`), [128, 260, 324, 388].map(n => `0061be04/0061a7e0 @${n}`));
  assert.deepStrictEqual(res.rows.filter(r => r.status !== 'ok' && !(r.status === 'stopped' && !ADDRS.includes(parseInt(r.at, 16))))
    .map(r => `@${r.n} ${r.status} ${r.at || ''}`), []);
});

// --- the calls of 007b31a0 ---------------------------------------------

const read = f => GS.decode(new Uint8Array(fs.readFileSync(f)));

function cloneState(st) {
  const regions = {};
  for (const [k, g] of Object.entries(st.regions)) regions[k] = { lo: g.lo, len: g.len, buf: g.buf.slice() };
  return Object.assign({}, st, {
    regions,
    sizes: new Map(st.sizes),
    free: new Map([...st.free].map(([k, v]) => [k, v.slice()])),
    files: new Map([...st.files].map(([k, o]) => [k, Object.assign({}, o, { data: o.data.slice() })])),
    finds: new Map([...st.finds].map(([k, v]) => [k, v.map(e => e.slice())])),
    vfs: { overlay: new Map(st.vfs.overlay), deleted: new Set(st.vfs.deleted), dirs: new Set(st.vfs.dirs) },
  });
}

// the day's state at each step's pre record, replayed once in order
const bases = new Map();
let cur = null, upto = -1;
function baseState(k) {
  if (bases.has(k)) return bases.get(k);
  if (!cur) cur = GS.emptyState();
  const files = fs.readdirSync(DIR).filter(x => /^\d{4}\.cmgs$/.test(x)).sort();
  for (let i = upto + 1; i <= k; i++) GS.applyRecord(cur, read(path.join(DIR, files[i])));
  upto = k;
  bases.set(k, cloneState(cur));
  return bases.get(k);
}

// our ports from a case's pre record; the differences from its post
function runCase(name, step, plant) {
  const { regAll } = W1S.legSetups(SRC);
  const extra = W2S.gamePorts(SRC);
  const st = cloneState(baseState(step));
  GS.applyRecord(st, read(path.join(CDIR, name + '-pre.cmgs')));
  const meta = st.meta;
  const esp = (meta.esp - 4) >>> 0;
  const before = Object.assign({}, st, {
    files: new Map([...st.files].map(([k, o]) => [k, Object.assign({}, o, { data: o.data.slice() })])) });
  const R = T.runtimeAt(before, esp, undefined, true);
  const teb = before.regions.teb;
  if (teb && teb.len) R.m.addSegment(teb.lo, teb.buf.slice(0, teb.len));
  regAll(R);
  for (const [a, f] of Object.entries(extra)) if (!R.ports.has(Number(a))) R.ports.set(Number(a), f);
  if (plant) plant(R);
  const g = meta.regs;
  R.regs = { ebx: g.ebx >>> 0, esi: g.esi >>> 0, edi: g.edi >>> 0, ebp: g.ebp >>> 0 };
  const eax = R.call(FUNC, meta.ecx >>> 0, meta.args[0] >>> 0);
  const got = GS.stateOf(R.m, R.env, before);
  GS.applyRecord(st, read(path.join(CDIR, name + '-post.cmgs')));
  const r = compare(st, got, { limit: 4 });
  const same = GS.sameState(st, got).filter(x => x !== 'mem.stack' && x !== 'mem.teb');
  // slack compared side against side (game-cmp.js rule 3, W2-SLK; as
  // w2s_steps.js diffCount): slack_nonzero is for information only
  const n = r.blocks_only_a + r.blocks_only_b + r.size_differs + r.live_bytes + r.slack_differs
    + r.dead_bytes_differ + r.data_bytes + same.length;
  return { diffs: n, first: r.first, same, eax: eax >>> 0, want: st.meta.eax >>> 0 };
}

const cases = () => JSON.parse(fs.readFileSync(path.join(CDIR, 'index.json'), 'utf8')).cases;
// variants that reach a function nobody ported yet (the away club's vf
// +0x18, 0074ec30, on the clubs' +0x20 path): they may stop there
const STOP_OK = /-(home20|home20b|away20)$/;

test('the original\'s calls of 007b31a0 give 0 and its eax', { skip: cskip }, () => {
  const bad = [], stopped = [];
  const all = Object.entries(cases());
  assert.ok(all.length >= 4);
  for (const [name, c] of all) {
    let r;
    try { r = runCase(name, c.step); } catch (e) {
      if (STOP_OK.test(name) && /not ported/.test(e.message)) { stopped.push(name); continue; }
      bad.push(`${name}: ${e.message}`);
      continue;
    }
    if (r.diffs || r.eax !== r.want) bad.push(`${name}: ${r.diffs} ${JSON.stringify(r.first)} ${r.same} eax ${r.eax.toString(16)}/${r.want.toString(16)}`);
  }
  assert.deepStrictEqual(bad, []);
  console.log(`# ${all.length - stopped.length} cases 0, ${stopped.length} stopped: ${stopped.join(' ')}`);
});

// reverse check on the path the day takes: 007b25c0's home factor (out0)
// 5 % larger; reported by at least one of the day's four calls (in s128 a
// later part replaces the home number, so not by every one)
test('a planted fault in 007b25c0 is reported', { skip: cskip }, () => {
  const plant = R => {
    const f = R.ports.get(0x007b25c0);
    R.ports.set(0x007b25c0, (R2, t, h, a, o0, o1) => {
      const v = f(R2, t, h, a, o0, o1);
      const dv = new DataView(new ArrayBuffer(8));
      dv.setUint32(0, R2.m.u32(o0 >>> 0), true);
      dv.setUint32(4, R2.m.u32((o0 + 4) >>> 0), true);
      dv.setFloat64(0, dv.getFloat64(0, true) * 1.05, true);
      R2.m.w32(o0 >>> 0, dv.getUint32(0, true));
      R2.m.w32((o0 + 4) >>> 0, dv.getUint32(4, true));
      return v;
    });
  };
  const hit = [128, 260, 324, 388].filter(k => { const r = runCase('s' + k, k, plant); return r.diffs > 0 || r.eax !== r.want; });
  console.log(`# planted fault reported by s${hit.join(', s')}`);
  assert.ok(hit.length > 0, 'the planted fault was not reported');
});
