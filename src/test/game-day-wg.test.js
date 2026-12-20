// W2-WG: the world-side getters of a MATCH set-up (src/game/game-day-wg.js;
// docs/game-day.md, W2-WG) against the original:
//  - the four set-up steps 008e97c0 of save 222's day run past 006df410
//    and the officials' names and stop at the next world function nobody
//    ported yet (STEP_STOPS);
//  - each call the original makes inside those set-ups of the functions
//    recorded by tools/game-oracle/w2wg_cases.py runs our port from the
//    same state: it gives 0 differences or stops where listed (CASE_STOPS);
//  - small pure getters against hand-made records;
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
const WG = require('../game/game-day-wg.js');
const Rt = require('../game/game-rt.js');
const DIR = path.join(W2S.STEPS_DIR, '222');
const CDIR = path.join(ROOT, 'copy', 'game-oracle', 'w2wg');
const skip = !fs.existsSync(path.join(DIR, 'index.json')) && 'no ' + DIR;
const cskip = skip || (!fs.existsSync(path.join(CDIR, 'index.json')) && 'no ' + CDIR);

// pre records of the day's four set-ups (play_fixture 0061a7e0)
const SETUP = [137, 265, 329, 393];
// where each set-up step stops now (the next world function nobody ported)
const STEP_STOPS = new Set(['0096f380']);
// per recorded function whose full eax waits on a callee outside this
// relay's files (docs/game-day.md, W2-EAX): only al is compared there; the
// rest is reported. Remove an entry when its callee returns the full eax.
const EAX_PENDING = {};
// per recorded function: the places it may stop at (a function not listed
// must give 0 differences)
const CASE_STOPS = {
};

test('game-day-wg.js: every port has a SPEC entry', () => {
  assert.deepStrictEqual(Object.keys(WG.PORTS).filter(a => !WG.SPEC[a]), []);
});

// a flat memory for the pure getters
function flat(bytes) {
  const b = new Uint8Array(0x400);
  for (const [a, v] of Object.entries(bytes)) b[+a] = v;
  const m = {
    u8: a => b[a], i8: a => (b[a] << 24) >> 24,
    u16: a => b[a] | (b[a + 1] << 8),
    u32: a => (b[a] | (b[a + 1] << 8) | (b[a + 2] << 16) | (b[a + 3] << 24)) >>> 0,
  };
  return { m };
}

test('0079bf30 .. 0079c1b0: the rating sums keep the low-byte arithmetic', () => {
  // row 1 (+0x14): bytes +0x1e .. +0x2e of the row
  const row = 0x14, by = {};
  const vals = [0x90, 0xf0, 0x20, 0x81, 0x7f, 0xc0, 0x10, 0x05, 0xff, 0x80, 0x33, 0x44, 0x55, 0xee, 0x66, 0x77, 0x88];
  vals.forEach((v, i) => { by[row + 0x1e + i] = v; });
  const R = flat(by);
  const P = WG.PORTS;
  const s8 = v => (v << 24) >> 24;
  const b = k => vals[k - 0x1e];
  const lo = (r, x) => ((r & ~0xff) | (x & 0xff)) >>> 0;
  assert.strictEqual(P[0x0079bf80](R, 0, 1), (b(0x1f) + s8(b(0x1e))) >>> 0);
  assert.strictEqual(P[0x0079bfa0](R, 0, 1), (lo(s8(b(0x1e)) >>> 0, b(0x1e) + b(0x1f)) + b(0x1f)) >>> 0);
  assert.strictEqual(P[0x0079c0e0](R, 0, 1), (s8(b(0x28)) + s8(b(0x29))) >>> 0);
  assert.strictEqual(P[0x0079c1b0](R, 0, 1),
    (lo(s8(b(0x28)) >>> 0, b(0x28) + b(0x29) + b(0x2a) + b(0x2b) + b(0x2c) + b(0x2d)) + b(0x2e)) >>> 0);
  assert.strictEqual(P[0x0079bf70](R, 0, 1) & 0xff, b(0x1e));
  assert.strictEqual(P[0x0079c0c0](R, 0, 1) & 0xff, by[0x3c] || 0);
});

function setupSteps(plant) {
  const res = W2S.runSave('222', { only: new Set(['008e97c0']), plant });
  const by = {};
  for (const r of res.rows) by[r.n] = r;
  return { rows: res.rows, by };
}

test('save 222: the set-up steps run past 006df410 and stop at the next world function', { skip }, () => {
  const { rows, by } = setupSteps();
  assert.strictEqual(rows.length, 4);
  for (const n of SETUP) {
    const r = by[n];
    assert.ok(r && (r.status === 'ok' || (r.status === 'stopped' && STEP_STOPS.has(r.at))), `${n}: ${JSON.stringify(r)}`);
  }
});

// --- the calls inside the set-ups (w2wg_cases.py) ---------------------------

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
  const n = WG.SPEC[fn].args;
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
  // slack compared side against side (game-cmp.js rule 3, W2-SLK; as
  // w2s_steps.js diffCount): slack_nonzero is for information only
  const d = r.blocks_only_a + r.blocks_only_b + r.size_differs + r.live_bytes + r.slack_differs
    + r.dead_bytes_differ + r.data_bytes + same.length;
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
  const bad = [], pending = [];
  const seen = {};
  for (const name of names) {
    const fn = index().cases[name].fn;
    const r = runCase(name);
    const tag = r.stopped ? 'stop ' + r.stopped : (r.diffs === 0 ? 'ok' : 'diff');
    (seen[fn] = seen[fn] || {})[tag] = ((seen[fn] || {})[tag] || 0) + 1;
    if (r.stopped) {
      if (!(CASE_STOPS[fn] || []).includes(r.stopped)) bad.push(`${name}: stopped at ${r.stopped}`);
    } else if (r.diffs !== 0) {
      bad.push(`${name}: ${r.diffs} differences ${JSON.stringify(r.first)} ${JSON.stringify(r.same)}`);
    } else if (r.eax !== r.want) {
      const msg = `${name}: eax ${r.eax.toString(16)} want ${r.want.toString(16)}`;
      if (EAX_PENDING[fn] && (r.eax & 0xff) === (r.want & 0xff)) pending.push(msg);
      else bad.push(msg);
    }
  }
  console.log(JSON.stringify(seen));
  if (pending.length) console.log('eax pending (al equal):', JSON.stringify(pending));
  assert.deepStrictEqual(bad, []);
});

// reverse checks on paths the day takes, each on a case that gives 0
// differences unplanted: 006df410's out[0] off by one; the person name's
// out text's first unit changed after 00723fa0.
test('save 222: planted faults are reported', { skip: cskip }, () => {
  const names = Object.keys(index().cases);
  const plants = [
    ['006df410', 0x006df410, (R2, args) => R2.m.w8(args[0] >>> 0, R2.m.u8(args[0] >>> 0) + 1)],
    ['00723fa0', 0x00723fa0, (R2, args) => {
      const buf = R2.m.u32(R2.m.u32((args[0] >>> 0) + 4) + 8);
      R2.m.w16(buf, R2.m.u16(buf) + 1);
    }],
  ];
  let checked = 0;
  for (const [fn, addr, hit] of plants) {
    const name = names.find(n => index().cases[n].fn === fn && runCase(n).diffs === 0);
    if (!name) continue;
    const r = runCase(name, R => {
      const f = R.ports.get(addr);
      R.ports.set(addr, (R2, ecx, ...a) => { const v = f(R2, ecx, ...a); hit(R2, a, ecx >>> 0); return v; });
    });
    assert.ok(!r.stopped && r.diffs > 0, `${name}: planted fault not reported`);
    checked++;
  }
  assert.strictEqual(checked, plants.length);
});
