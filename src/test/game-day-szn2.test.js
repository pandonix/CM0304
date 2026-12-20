// W2-SZN2: the 007a8490 branch of the season change (src/game/game-day-szn2.js;
// docs/game-day.md, W2-SZN2) against the original:
//  - small functions against hand-made records;
//  - the two season-change steps of save 222's day 231 (w2steps/222-d231):
//    group 0 (record 447) and group 1 (record 449, the one that runs
//    007a8490) end as WANT says;
//  - each call the original makes inside record 449 of the functions
//    recorded by tools/game-oracle/w2szn2_cases.py runs our port from the
//    same state (the whole of eax compared, entry eax from the record): 0
//    differences or a stop listed in CASE_STOPS;
//  - faults planted on paths the day takes are reported.
// Heavy (a replay of the day-231 records; about 1 GB): run it alone through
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
const Rt = require('../game/game-rt.js');
const SZN2 = require('../game/game-day-szn2.js');
const DIR = path.join(W2S.STEPS_DIR, '222-d231');
const CDIR = path.join(ROOT, 'copy', 'game-oracle', 'w2szn2');
const skip = !fs.existsSync(path.join(DIR, 'index.json')) && 'no ' + DIR;
const cskip = skip || (!fs.existsSync(path.join(CDIR, 'index.json')) && 'no ' + CDIR);

// the season-change steps (pre records) and where each must end
const WANT = { 447: 'ok', 449: 'ok' };
// per recorded function: the places it may stop at (none: 0 differences)
const CASE_STOPS = {};
// functions whose eax is compared under a mask only: [mask, why]
const EAX_PENDING = {
  '007c3620': [0xff, 'the upper bytes are 007c2b50\'s (game-rules-groups.js), whose port returns al only'],
  '007c1e50': [0, 'eax is what msvcr71\'s qsort leaves (not modelled by the qsort port)'],
};

const u32 = v => v >>> 0;

test('game-day-szn2.js: every port has a SPEC entry', () => {
  assert.deepStrictEqual(Object.keys(SZN2.PORTS).filter(a => !SZN2.SPEC[a]), []);
});

// a flat memory for the small functions
function flat(words) {
  const b = new Uint8Array(0x400);
  const m = {
    u8: a => b[a], i8: a => (b[a] << 24) >> 24,
    u16: a => b[a] | (b[a + 1] << 8),
    u32: a => (b[a] | (b[a + 1] << 8) | (b[a + 2] << 16) | (b[a + 3] << 24)) >>> 0,
    w32: (a, v) => { for (let k = 0; k < 4; k++) b[a + k] = (v >>> (8 * k)) & 0xff; },
    w16: (a, v) => { b[a] = v & 0xff; b[a + 1] = (v >>> 8) & 0xff; },
    w8: (a, v) => { b[a] = v & 0xff; },
  };
  for (const [a, v] of Object.entries(words)) m.w32(+a, v);
  return { m, sp: 0x300 };
}

test('007bf130 / 007edec0 / 007c4360: comparator, copy, the dates', () => {
  const P = SZN2.PORTS;
  // a -> 0x40 -> 0x80 (+8 = 7); b -> 0x50 -> 0x90 (+8 = 9)
  const R = flat({ 0x10: 0x40, 0x40: 0x80, 0x88: 7, 0x14: 0x50, 0x50: 0x90, 0x98: 9 });
  assert.strictEqual(P[0x007bf130](R, 0, 0x10, 0x14), u32(-2));
  assert.strictEqual(P[0x007bf130](R, 0, 0x14, 0x10), 2);
  R.m.w32(0x104, 0x11111111); R.m.w32(0x108, 0x22222222); R.m.w32(0x10c, 0x33333333);
  assert.strictEqual(P[0x007edec0](R, 0x200, 0x100), 0x200);
  assert.deepStrictEqual([R.m.u32(0x204), R.m.u32(0x208), R.m.u32(0x20c)], [0x11111111, 0x22222222, 0x33]);
  assert.strictEqual(P[0x007c4360](R, 0x100), 0x00ab53bc);
  assert.deepStrictEqual([0x24, 0x2c, 0x38, 0x40, 0x4c, 0x54, 0x60, 0x68].map(o => R.m.u32(0x100 + o)), Array(8).fill(0x00ab53bc));
});

function seasonSteps(plant) {
  const res = W2S.runSave('222-d231', { only: new Set(['007a8f30']), plant });
  const by = {};
  for (const r of res.rows) by[r.n] = r;
  return by;
}
const tag = r => (r ? (r.status === 'stopped' ? 'stopped ' + r.at : r.status) : 'missing');

test('save 222 day 231: both season-change steps end as WANT says', { skip }, () => {
  const by = seasonSteps();
  const got = {};
  for (const n of Object.keys(WANT)) got[n] = tag(by[n]);
  assert.deepStrictEqual(got, WANT, JSON.stringify(Object.values(by).map(r => [r.n, r.status, r.diffs, r.at, r.first])));
});

// --- the calls inside record 449 (w2szn2_cases.py) ---------------------------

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

let idxCache = null;
function index() {
  if (!idxCache) idxCache = JSON.parse(fs.readFileSync(path.join(CDIR, 'index.json'), 'utf8'));
  return idxCache;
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
  const n = SZN2.SPEC[fn].args;
  let eax;
  try {
    eax = R.call(fn, meta.ecx >>> 0, ...meta.args.slice(0, n));
  } catch (e) {
    const m = /0x([0-9a-f]{8}) not ported/.exec(String(e && e.message));
    if (m) return { stopped: m[1] };
    const b = e instanceof Rt.Unported && /\(0x([0-9a-f]{8})\)/.exec(e.message);
    if (b) return { stopped: b[1] };
    throw e;
  }
  const got = GS.stateOf(R.m, R.env, before);
  GS.applyRecord(st, read(path.join(CDIR, name + '-post.cmgs')));
  const r = compare(st, got, { limit: 4 });
  const same = GS.sameState(st, got).filter(x => x !== 'mem.stack' && x !== 'mem.teb');
  const mask = EAX_PENDING[idx.fn] ? EAX_PENDING[idx.fn][0] : 0xffffffff;
  const eaxBad = ((eax & mask) >>> 0) !== ((st.meta.eax & mask) >>> 0) ? 1 : 0;
  // slack compared side against side (game-cmp.js rule 3, W2-SLK)
  const d = r.blocks_only_a + r.blocks_only_b + r.size_differs + r.live_bytes + r.slack_differs
    + r.dead_bytes_differ + r.data_bytes + same.length + eaxBad;
  return { diffs: d, first: r.first, same, eax: eax >>> 0, want: st.meta.eax >>> 0 };
}

test('save 222 day 231: every recorded call gives 0 differences or stops where listed', { skip: cskip }, () => {
  const names = Object.keys(index().cases);
  assert.ok(names.length > 0);
  const bad = [];
  const seen = {};
  for (const name of names) {
    const fn = index().cases[name].fn;
    const r = runCase(name);
    const t = r.stopped ? 'stop ' + r.stopped : (r.diffs === 0 ? 'ok' : 'diff');
    (seen[fn] = seen[fn] || {})[t] = ((seen[fn] || {})[t] || 0) + 1;
    if (r.stopped) {
      if (!(CASE_STOPS[fn] || []).includes(r.stopped)) bad.push(`${name}: stopped at ${r.stopped}`);
    } else if (r.diffs !== 0) {
      bad.push(`${name}: ${r.diffs} differences ${JSON.stringify(r.first)} ${JSON.stringify(r.same)} eax ${r.eax.toString(16)} want ${r.want.toString(16)}`);
    }
  }
  console.log(JSON.stringify(seen));
  assert.deepStrictEqual(bad, []);
});

// reverse checks on paths the day takes (record 449 and the cases): the
// season year 007b6a90 leaves one more (memory); 007c1a40 leaving the
// table's +0x38 as it was (the history file: vfs; a slip this relay made
// and the step found); 0074fa20 not run (memory: the clubs keep the
// competition).
const PLANTS = [
  ['007b6a90 year + 1', 0x007b6a90, (R2, s, v) => { R2.m.w16(u32(s + 0x7c), R2.m.u16(u32(s + 0x7c)) + 1); return v; }],
  ['007c1a40 without +0x38', 0x007c1a40, (R2, s, v) => { R2.m.w32(u32(s + 0x38), 0); return v; }],
];
test('save 222 day 231: planted faults are reported', { skip }, () => {
  for (const [name, addr, hit] of PLANTS) {
    const by = seasonSteps(R => {
      const f = R.ports.get(addr);
      R.ports.set(addr, (R2, ecx, ...a) => hit(R2, u32(ecx), u32(f(R2, ecx, ...a))));
    });
    assert.notStrictEqual(tag(by[449]), WANT[449], `${name}: not reported (${JSON.stringify(by[449])})`);
  }
  const by = seasonSteps(R => R.ports.set(0x0074fa20, () => 0));
  assert.notStrictEqual(tag(by[449]), WANT[449], `0074fa20 skipped: not reported (${JSON.stringify(by[449])})`);
});
