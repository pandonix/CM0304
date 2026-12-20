// W2-WG2: the getters between create_squad and the AI squad selection
// (src/game/game-day-wg2.js; docs/game-day.md, W2-WG2) against the
// original:
//  - the four set-up steps 008e97c0 of save 222's day run past 0076d7f0
//    (00760410) and stop at the next function nobody ported yet
//    (STEP_STOPS);
//  - each call the original makes inside those set-ups of the functions
//    recorded by tools/game-oracle/w2wg2_cases.py runs our port from the
//    same state: it gives 0 differences or stops where listed (CASE_STOPS);
//  - small getters against hand-made records;
//  - faults planted on paths the day takes are reported.
// Heavy (replays of the day's records; about 1.5 GB): run it alone through
// heavy.sh. Skipped without the save-derived records (copy/, not in git).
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
const WG2 = require('../game/game-day-wg2.js');
const Rt = require('../game/game-rt.js');
const DIR = path.join(W2S.STEPS_DIR, '222');
const CDIR = path.join(ROOT, 'copy', 'game-oracle', 'w2wg2');
const skip = !fs.existsSync(path.join(DIR, 'index.json')) && 'no ' + DIR;
const cskip = skip || (!fs.existsSync(path.join(CDIR, 'index.json')) && 'no ' + CDIR);

// pre records of the day's four set-ups (play_fixture 0061a7e0)
const SETUP = [137, 265, 329, 393];
// where each set-up step stops now (the next function nobody ported)
const STEP_STOPS = new Set(['0096f380']);
// per recorded function: the places it may stop at (a function not listed
// must give 0 differences)
const CASE_STOPS = {
};

test('game-day-wg2.js: every port has a SPEC entry', () => {
  assert.deepStrictEqual(Object.keys(WG2.PORTS).filter(a => !WG2.SPEC[a]), []);
});

// a flat memory for the small getters
function flat(words) {
  const b = new Uint8Array(0x400);
  const m = {
    u8: a => b[a], i8: a => (b[a] << 24) >> 24,
    u16: a => b[a] | (b[a + 1] << 8),
    u32: a => (b[a] | (b[a + 1] << 8) | (b[a + 2] << 16) | (b[a + 3] << 24)) >>> 0,
    i32: a => b[a] | (b[a + 1] << 8) | (b[a + 2] << 16) | (b[a + 3] << 24),
    w32: (a, v) => { for (let k = 0; k < 4; k++) b[a + k] = (v >>> (8 * k)) & 0xff; },
    w8: (a, v) => { b[a] = v & 0xff; },
  };
  for (const [a, v] of Object.entries(words)) m.w32(+a, v);
  return { m };
}

test('00785520: the contract comparator orders by person id, then club id', () => {
  const P = WG2.PORTS;
  // key record at 0x100 (pointer at 0x10), element record at 0x140 (pointer
  // at 0x14); person objects at 0x200 / 0x210 (+8 ids), clubs at 0x220 / 0x230
  const R = flat({ 0x10: 0x100, 0x14: 0x140, 0x208: 7, 0x218: 9, 0x228: 30, 0x238: 31 });
  const set = (k, a, b, c) => { R.m.w32(k, a); R.m.w32(k + 4, b); R.m.w8(k + 8, c); };
  set(0x100, 0x200, 0x220, 0xff);
  set(0x140, 0x210, 0x220, 3);
  assert.strictEqual(P[0x00785520](R, 0, 0x10, 0x14) | 0, 7 - 9);
  set(0x140, 0x200, 0x230, 3);
  assert.strictEqual(P[0x00785520](R, 0, 0x10, 0x14) | 0, 30 - 31);
  set(0x140, 0x200, 0x220, 3);
  assert.strictEqual(P[0x00785520](R, 0, 0x10, 0x14), 0);   // key byte -1: equal
  set(0x100, 0x200, 0x220, 1);
  assert.strictEqual(P[0x00785520](R, 0, 0x10, 0x14), 2);
  set(0x100, 0, 0x220, 1);
  assert.strictEqual(P[0x00785520](R, 0, 0x10, 0x14), 1);
  set(0x100, 0x200, 0x220, 1); set(0x140, 0, 0x220, 1);
  assert.strictEqual(P[0x00785520](R, 0, 0x10, 0x14) | 0, -1);
});

test('00612b90 / 00612bd0: a row short by the club id, 4750 otherwise (ax only)', () => {
  const P = WG2.PORTS;
  // table at 0x10: +8 rows at 0x100, +0x14 -> 0x3c -> 0x40 (highest index +8 = 2)
  const R = flat({ 0x18: 0x100, 0x24: 0x3c, 0x3c: 0x40, 0x48: 2, 0x308: 1, 0x318: 3 });
  R.m.w32(0x100 + 0x44 + 8, 0x1234); R.m.w32(0x100 + 0x44 + 0x18, 0x5678);
  assert.strictEqual(P[0x00612b90](R, 0x10, 0x300) & 0xffff, 0x1234);
  assert.strictEqual(P[0x00612bd0](R, 0x10, 0x300) & 0xffff, 0x5678);
  assert.strictEqual(P[0x00612b90](R, 0x10, 0x310), 0x128e);  // id 3 > 2: ax 4750, high half of 3
  assert.strictEqual(P[0x00612bd0](R, 0x10, 0), 0x128e);
});

function setupSteps(plant) {
  const res = W2S.runSave('222', { only: new Set(['008e97c0']), plant });
  const by = {};
  for (const r of res.rows) by[r.n] = r;
  return { rows: res.rows, by };
}

test('save 222: the set-up steps run past 0076d7f0 and stop at the next function', { skip }, () => {
  const { rows, by } = setupSteps();
  assert.strictEqual(rows.length, 4);
  for (const n of SETUP) {
    const r = by[n];
    assert.ok(r && (r.status === 'ok' || (r.status === 'stopped' && STEP_STOPS.has(r.at))), `${n}: ${JSON.stringify(r)}`);
  }
});

// --- the calls inside the set-ups (w2wg2_cases.py) ---------------------------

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

let ports = null;
function runCase(name, plant) {
  if (!ports) ports = { regAll: W1S.legSetups(SRC).regAll, extra: W2S.gamePorts(SRC) };
  const idx = index().cases[name];
  const st = cloneState(baseState(idx.step));
  GS.applyRecord(st, read(path.join(CDIR, name + '-pre.cmgs')));
  const meta = st.meta;
  const esp = (meta.esp - 4) >>> 0;
  const before = Object.assign({}, st, {
    files: new Map([...st.files].map(([k, o]) => [k, Object.assign({}, o, { data: o.data.slice() })])) });
  const R = T.runtimeAt(before, esp, undefined, true);
  const teb = before.regions.teb;
  if (teb && teb.len) R.m.addSegment(teb.lo, teb.buf.slice(0, teb.len));
  ports.regAll(R);
  for (const [a, f] of Object.entries(ports.extra)) if (!R.ports.has(Number(a))) R.ports.set(Number(a), f);
  if (plant) plant(R);
  const g = meta.regs;
  R.regs = { ebx: g.ebx >>> 0, esi: g.esi >>> 0, edi: g.edi >>> 0, ebp: g.ebp >>> 0, eax: g.eax >>> 0 };
  const fn = parseInt(idx.fn, 16);
  const n = WG2.SPEC[fn].args;
  let eax;
  try {
    eax = R.call(fn, meta.ecx >>> 0, ...meta.args.slice(0, n));
  } catch (e) {
    const m = /0x([0-9a-f]{8}) not ported/.exec(String(e && e.message));
    if (m) return { stopped: m[1] };
    // a ported function's untaken branch (Unported with the branch address)
    const b = e instanceof Rt.Unported && /\(0x([0-9a-f]{8})\)/.exec(e.message);
    if (b) return { stopped: b[1] };
    throw e;
  }
  const got = GS.stateOf(R.m, R.env, before);
  GS.applyRecord(st, read(path.join(CDIR, name + '-post.cmgs')));
  const r = compare(st, got, { limit: 4 });
  const same = GS.sameState(st, got).filter(x => x !== 'mem.stack' && x !== 'mem.teb');
  // the result too: the whole of eax (a port that sets only al / ax keeps
  // the high bytes eax held at entry: R.regs.eax below)
  const eaxBad = (eax >>> 0) !== (st.meta.eax >>> 0) ? 1 : 0;
  // slack compared side against side (game-cmp.js rule 3, W2-SLK; as
  // w2s_steps.js diffCount): slack_nonzero is for information only
  const d = r.blocks_only_a + r.blocks_only_b + r.size_differs + r.live_bytes + r.slack_differs
    + r.dead_bytes_differ + r.data_bytes + same.length + eaxBad;
  return { diffs: d, first: r.first, same, eax: eax >>> 0, want: st.meta.eax >>> 0 };
}

let idxCache = null;
function index() {
  if (!idxCache) idxCache = JSON.parse(fs.readFileSync(path.join(CDIR, 'index.json'), 'utf8'));
  return idxCache;
}


test('save 222: every recorded call gives 0 differences or stops where listed', { skip: cskip }, () => {
  const names = Object.keys(index().cases);
  assert.ok(names.length > 0);
  const bad = [];
  const seen = {};
  for (const name of names) {
    const fn = index().cases[name].fn;
    const r = runCase(name);
    const tag = r.stopped ? 'stop ' + r.stopped : (r.diffs === 0 ? 'ok' : 'diff');
    (seen[fn] = seen[fn] || {})[tag] = ((seen[fn] || {})[tag] || 0) + 1;
    if (r.stopped) {
      if (!(CASE_STOPS[fn] || []).includes(r.stopped)) bad.push(`${name}: stopped at ${r.stopped}`);
    } else if (r.diffs !== 0) {
      bad.push(`${name}: ${r.diffs} differences ${JSON.stringify(r.first)} ${JSON.stringify(r.same)} eax ${r.eax.toString(16)} want ${r.want.toString(16)}`);
    }
  }
  console.log(JSON.stringify(seen));
  assert.deepStrictEqual(bad, []);
});

// reverse checks on paths the day takes, each on a case that gives 0
// differences unplanted: 00760410's al plus 1 (the result is compared); 00785670's found contract's byte +8 plus 1 (memory).
test('save 222: planted faults are reported', { skip: cskip }, () => {
  const names = Object.keys(index().cases);
  const plants = [
    ['00760410', 0x00760410, (R2, args, ecx, v) => ((v & ~0xff) | ((v + 1) & 0xff)) >>> 0],
    ['00785670', 0x00785670, (R2, args, ecx, v) => { if (v) R2.m.w8(u32(v + 8), R2.m.u8(u32(v + 8)) + 1); return v; }],
  ];
  let checked = 0;
  for (const [fn, addr, hit] of plants) {
    const name = names.find(n => index().cases[n].fn === fn && index().cases[n].eax !== 0 && runCase(n).diffs === 0);
    if (!name) continue;
    const r = runCase(name, R => {
      const f = R.ports.get(addr);
      R.ports.set(addr, (R2, ecx, ...a) => hit(R2, a, ecx >>> 0, f(R2, ecx, ...a) >>> 0));
    });
    assert.ok(!r.stopped && r.diffs > 0, `${name}: planted fault not reported`);
    checked++;
  }
  assert.strictEqual(checked, plants.length);
});

const u32 = v => v >>> 0;
