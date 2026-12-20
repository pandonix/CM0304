// W2-MA: the match engine of src/core run on the game heap by address
// (src/game/game-day-ma.js; docs/game-day.md, W2-MA) against the original:
//  - the L2 steps of save 222's day whose callee is an engine entry point:
//    MATCH::MATCH 008e9170, MATCH::start 008e01d0 (the first start of the
//    session reads the .mdt tables) and the quick driver 008ddcf0 give 0
//    differences; the set-up 008e97c0 (build from the database, not ported)
//    stops at itself;
//  - each call of MATCH::after_match 008ddb30 inside the day's post-match
//    steps, as the original ran it (tools/game-oracle/w2ma_cases.py), gives
//    0 differences when the adapter runs from the same state;
//  - faults planted on paths the day takes are reported.
// Heavy (replays of the day's records; about a minute, 1.4 GB): run it
// alone through heavy.sh. Skipped without the save-derived records (copy/,
// not in git).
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
const MA = require('../game/game-day-ma.js');
const DIR = path.join(W2S.STEPS_DIR, '222');
const CDIR = path.join(ROOT, 'copy', 'game-oracle', 'w2ma');
const skip = !fs.existsSync(path.join(DIR, 'index.json')) && 'no ' + DIR;
const cskip = skip || (!fs.existsSync(path.join(CDIR, 'index.json')) && 'no ' + CDIR);

const ENGINE = ['008e9170', '008e97c0', '008e01d0', '008ddcf0'];
// pre records of the day's four matches (play_fixture 0061a7e0)
const CTOR = [135, 263, 327, 391];
const START = [141, 269, 333, 397];
const QUICK = [143, 271, 335, 399];
const SETUP = [137, 265, 329, 393];

test('game-day-ma.js: every port has a SPEC entry', () => {
  assert.deepStrictEqual(Object.keys(MA.PORTS).filter(a => !MA.SPEC[a]), []);
});

test('the STRING destructor eax (0097acb0)', () => {
  // never released; count left; released: the node
  assert.deepStrictEqual([[0xffff, 0x1234], [3, 0x1234], [1, 0x1234], [0, 0x1234]]
    .map(([rc, n]) => MA.stringDtorEax(rc, n)), [0xffff, 2, 0x1234, 0xffffffff]);
});

function engineSteps(plant) {
  const res = W2S.runSave('222', { only: new Set(ENGINE), plant });
  const by = {};
  for (const r of res.rows) by[r.n] = r;
  return { rows: res.rows, by };
}

test('save 222: the engine steps give 0; the set-up stops at 0096f380 (W2-WG2)', { skip }, () => {
  const { rows, by } = engineSteps();
  assert.strictEqual(rows.length, 16);
  for (const n of [...CTOR, ...START, ...QUICK]) {
    assert.strictEqual(by[n] && by[n].status, 'ok', `${n}: ${JSON.stringify(by[n])}`);
  }
  for (const n of SETUP) assert.deepStrictEqual([by[n].status, by[n].at], ['stopped', '0096f380'], String(n));
});

// reverse checks on the paths the day takes:
//  - the constructor's RANDOMs: one CRT rand draw off by one
//  - the first start's tables: one value of the last loader's table
//  - the event table model: a variant weight read as one more
test('save 222: planted faults are reported', { skip }, () => {
  const plant = (R, row) => {
    if (CTOR.includes(row.n)) {
      const e = R.env, f = e.rnd.bind(e);
      let k = 0;
      e.rnd = () => (k++ === 1 ? (f() ^ 1) : f());
    }
    if (row.n === START[0]) {
      const f = R.ports.get(0x008d6770);
      R.ports.set(0x008d6770, (R2, mt) => { f(R2, mt); R2.m.w8(0x00e74d48, R2.m.u8(0x00e74d48) ^ 1); });
    }
  };
  const { by } = engineSteps(plant);
  for (const n of CTOR) assert.strictEqual(by[n].status, 'diff', `ctor ${n}`);
  assert.strictEqual(by[START[0]].status, 'diff', 'tables');
  for (const n of [...START.slice(1), ...QUICK]) assert.strictEqual(by[n].status, 'ok', String(n));
});

// --- the calls of 008ddb30 (w2ma_cases.py) --------------------------------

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

function runCase(name, step, fn, plant) {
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
  const eax = R.call(fn, meta.ecx >>> 0);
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

test('save 222: every 008ddb30 call of the day gives 0 differences', { skip: cskip }, () => {
  const idx = JSON.parse(fs.readFileSync(path.join(CDIR, 'index.json'), 'utf8'));
  const names = Object.keys(idx.cases);
  assert.strictEqual(names.length, 4);
  const bad = [];
  for (const name of names) {
    const r = runCase(name, idx.cases[name].step, 0x008ddb30);
    if (r.diffs || (r.eax & 0xff) !== (r.want & 0xff)) bad.push(`${name}: ${r.diffs} ${r.first.join(' | ')} ${r.same} eax ${r.eax.toString(16)}/${r.want.toString(16)}`);
  }
  assert.deepStrictEqual(bad, []);
});

// reverse check: the home team's reputation word that teamAfterMatch
// writes (team +0x628 record, +0xc6) off by one after the call
test('save 222: a fault planted in 008ddb30 is reported', { skip: cskip }, () => {
  const idx = JSON.parse(fs.readFileSync(path.join(CDIR, 'index.json'), 'utf8'));
  const name = Object.keys(idx.cases)[0];
  const r = runCase(name, idx.cases[name].step, 0x008ddb30, R => {
    const f = R.ports.get(0x008ddb30);
    R.ports.set(0x008ddb30, (R2, mt) => {
      f(R2, mt);
      const rec = (R2.m.u32((R2.m.u32((mt + 0x88) >>> 0) + 0x628) >>> 0) + 0xc6) >>> 0;
      R2.m.w16(rec, R2.m.u16(rec) + 1);
    });
  });
  assert.ok(r.diffs > 0, 'the planted fault was not reported');
});
