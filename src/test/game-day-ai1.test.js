// W2-AI1: piece 1 of the AI squad selection (src/game/game-day-ai1.js;
// docs/game-day.md, W2-AI1) against the original:
//  - the four set-up steps 008e97c0 of save 222's day still stop at
//    0096f380 (STEP_STOPS: its body and the rest of its subtree are later
//    pieces);
//  - each call the original makes inside those set-ups of the functions
//    recorded by tools/game-oracle/w2ai1_cases.py runs our port from the
//    same state (the whole of eax compared, entry eax from the record): it
//    gives 0 differences or stops where listed (CASE_STOPS);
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
const AI1 = require('../game/game-day-ai1.js');
const Rt = require('../game/game-rt.js');
const DIR = path.join(W2S.STEPS_DIR, '222');
const CDIR = path.join(ROOT, 'copy', 'game-oracle', 'w2ai1');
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

test('game-day-ai1.js: every port has a SPEC entry', () => {
  assert.deepStrictEqual(Object.keys(AI1.PORTS).filter(a => !AI1.SPEC[a]), []);
});

function setupSteps(plant) {
  const res = W2S.runSave('222', { only: new Set(['008e97c0']), plant });
  const by = {};
  for (const r of res.rows) by[r.n] = r;
  return { rows: res.rows, by };
}

test('save 222: the set-up steps still stop at 0096f380', { skip }, () => {
  const { rows, by } = setupSteps();
  assert.strictEqual(rows.length, 4);
  for (const n of SETUP) {
    const r = by[n];
    assert.ok(r && (r.status === 'ok' || (r.status === 'stopped' && STEP_STOPS.has(r.at))), `${n}: ${JSON.stringify(r)}`);
  }
});

// --- the calls inside the set-ups (w2ai1_cases.py) ---------------------------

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
  const n = AI1.SPEC[fn].args;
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
// differences unplanted: 00729ab0's result plus 0x100 (eax above al);
// 0075f7f0's found entry's byte +8 plus 1 (memory).
test('save 222: planted faults are reported', { skip: cskip }, () => {
  const names = Object.keys(index().cases);
  const plants = [
    ['00729ab0', 0x00729ab0, (R2, args, ecx, v) => (v + 0x100) >>> 0],
    ['0075f7f0', 0x0075f7f0, (R2, args, ecx, v) => { if (v) R2.m.w8(u32(v + 8), R2.m.u8(u32(v + 8)) + 1); return v; }],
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
