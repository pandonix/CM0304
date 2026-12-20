// W2-TOF: the transfer offer's evaluation 006c63a0 and what it reaches
// (src/game/game-day-tof.js; docs/game-day.md, W2-TOF) against the
// original:
//  - the NEWS steps (0064b460) of 222-d226 and the GAME steps that
//    broadcast to NEWS get past 006c63a0 (STEPS below);
//  - each call the original makes inside the NEWS steps of the functions
//    recorded by tools/game-oracle/w2tof_cases.py runs our port from the
//    same state (the whole of eax compared, entry eax from the record): 0
//    differences, or a stop where listed (CASE_STOPS);
//  - faults planted on paths the days take are reported.
// Heavy (replays of the day's records): run it alone through heavy.sh.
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
const TOF = require('../game/game-day-tof.js');
const Rt = require('../game/game-rt.js');

const u32 = v => v >>> 0;
const hx = a => (+a).toString(16).padStart(8, '0');
const MINE = new Set(Object.keys(TOF.PORTS).map(hx));
const line = r => `${r.call}/${r.callee} @${r.n}: ${r.status} ${r.at || ''} ${r.error || r.diffs || ''}`;
const has = s => fs.existsSync(path.join(W2S.STEPS_DIR, s, 'index.json'));

test('game-day-tof.js: every port has a SPEC entry', () => {
  assert.deepStrictEqual(Object.keys(TOF.PORTS).filter(a => !TOF.SPEC[a]), []);
});

// ---- the steps ---------------------------------------------------------------
// After W2-TOF (hand-back): on 222-d226 every NEWS step (0064b460) gives 0
// (the 34 that stopped at 006c63a0 included); no GAME step (0043f9d0) stops
// at a port of this file or at 006c63a0 / 00583ca0, and none gives diff or
// error.
const NEWS_OK = [576, 1344, 1396, 1422, 1470, 1494, 1526, 1556, 1584, 1610, 1640, 1692, 1768, 1798, 1824,
  1862, 1894, 1918, 1948, 1968, 1988, 2010, 2046, 2200, 2212, 2228, 2244, 2262, 2296, 2308, 2328, 2348, 2360,
  2382, 2414];
const STEPS = { '222-d226': { newsOk: NEWS_OK } };
const PAST = new Set(['006c63a0', '00583ca0']);

for (const save of Object.keys(STEPS)) {
  test(`save ${save}: the NEWS steps get past the offer's evaluation`, { skip: !has(save) && 'no ' + save }, () => {
    const res = W2S.runSave(save, { only: new Set(['0064b460', '0043f9d0']) });
    const news = res.rows.filter(r => r.callee === '0064b460');
    assert.ok(news.length > 0);
    const bad = res.rows.filter(r => r.status === 'diff' || r.status === 'error' ||
      (r.status === 'stopped' && (MINE.has(r.at) || PAST.has(r.at))));
    assert.deepStrictEqual(bad.map(line), []);
    assert.deepStrictEqual(news.filter(r => r.status === 'ok').map(r => r.n), STEPS[save].newsOk);
    const by = {};
    for (const r of res.rows) if (r.status !== 'ok') by[r.at] = (by[r.at] || 0) + 1;
    console.log(save, JSON.stringify(by));
  });
}

// ---- the calls inside the NEWS steps (w2tof_cases.py) ------------------------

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

// one replay per save: the steps' records applied in order up to a case's step
function caseSet(save) {
  const DIR = path.join(W2S.STEPS_DIR, save);
  const CDIR = path.join(ROOT, 'copy', 'game-oracle', 'w2tof', save);
  const skip = !has(save) ? 'no ' + DIR : !fs.existsSync(path.join(CDIR, 'index.json')) && 'no ' + CDIR;
  const bases = new Map();
  let cur = null, upto = -1, files = null, idx = null;
  const index = () => idx || (idx = JSON.parse(fs.readFileSync(path.join(CDIR, 'index.json'), 'utf8')));
  function baseState(k) {
    if (bases.has(k)) return bases.get(k);
    if (!cur) cur = GS.emptyState();
    if (!files) files = fs.readdirSync(DIR).filter(x => /^\d{4}\.cmgs$/.test(x)).sort();
    for (let i = upto + 1; i <= k; i++) GS.applyRecord(cur, read(path.join(DIR, files[i])));
    upto = k;
    bases.set(k, cloneState(cur));
    return bases.get(k);
  }
  return { save, skip, index, baseState, CDIR };
}

let ports = null;
function runCase(cs, name, plant) {
  if (!ports) ports = { regAll: W1S.legSetups(SRC).regAll, extra: W2S.gamePorts(SRC) };
  const idx = cs.index().cases[name];
  const st = cloneState(cs.baseState(idx.step));
  GS.applyRecord(st, read(path.join(cs.CDIR, name + '-pre.cmgs')));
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
  const n = TOF.SPEC[fn].args;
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
  GS.applyRecord(st, read(path.join(cs.CDIR, name + '-post.cmgs')));
  const r = compare(st, got, { limit: 4 });
  const same = GS.sameState(st, got).filter(x => x !== 'mem.stack' && x !== 'mem.teb');
  const eaxBad = (eax >>> 0) !== (st.meta.eax >>> 0) ? 1 : 0;
  // slack compared side against side (game-cmp.js rule 3, W2-SLK; as
  // w2s_steps.js diffCount): slack_nonzero is for information only
  const d = r.blocks_only_a + r.blocks_only_b + r.size_differs + r.live_bytes + r.slack_differs
    + r.dead_bytes_differ + r.data_bytes + same.length + eaxBad;
  return { diffs: d, first: r.first, same, eax: eax >>> 0, want: st.meta.eax >>> 0 };
}

// per recorded function: the places it may stop at (a function not listed
// must give 0 differences)
const CASE_STOPS = { '222-d226': {} };

const SETS = { '222-d226': caseSet('222-d226') };

for (const [save, cs] of Object.entries(SETS)) {
  test(`save ${save}: every recorded call gives 0 differences or stops where listed`, { skip: cs.skip }, () => {
    const names = Object.keys(cs.index().cases);
    assert.ok(names.length > 0);
    const bad = [];
    const seen = {};
    for (const name of names) {
      const fn = cs.index().cases[name].fn;
      const r = runCase(cs, name);
      const tag = r.stopped ? 'stop ' + r.stopped : (r.diffs === 0 ? 'ok' : 'diff');
      (seen[fn] = seen[fn] || {})[tag] = ((seen[fn] || {})[tag] || 0) + 1;
      if (r.stopped) {
        if (!(CASE_STOPS[save][fn] || []).includes(r.stopped)) bad.push(`${name}: stopped at ${r.stopped}`);
      } else if (r.diffs !== 0) {
        bad.push(`${name}: ${r.diffs} differences ${JSON.stringify(r.first)} ${JSON.stringify(r.same)} eax ${r.eax.toString(16)} want ${r.want.toString(16)}`);
      }
    }
    console.log(save, JSON.stringify(seen));
    assert.deepStrictEqual(bad, []);
  });
}

// reverse checks on paths day 226 takes, each on a case that gives 0
// differences unplanted: 006c63a0's result plus 0x100 (eax above al);
// 006c3ba0 saying no (006c63a0 then writes the reason 0x24 into the news
// item on the heap, and returns 2); 008081e0 saying yes (00809670 returns
// at once); 00807970 flipping the rule table's count byte +0x18 (memory).
// Tried first and not seen, because the original gives the same: 00807970
// finding no rule (00808080 then also ends with al 0, eax 0) and, in the
// 00759330 case, 00755f60 finding no entry (it finds none there either).
const PLANTS = [
  ['222-d226', '006c63a0', 0x006c63a0, (R2, a, ecx, v) => u32(v + 0x100)],
  ['222-d226', '006c63a0', 0x006c3ba0, (R2, a, ecx, v) => u32(v & ~0xff)],
  ['222-d226', '00809670', 0x008081e0, (R2, a, ecx, v) => u32((v & ~0xff) | 1)],
  ['222-d226', '00808080', 0x00807970, (R2, a, ecx, v) => { R2.m.w8(u32(ecx + 0x18), R2.m.u8(u32(ecx + 0x18)) ^ 1); return v; }],
];

test('planted faults are reported', { skip: SETS['222-d226'].skip }, () => {
  let checked = 0;
  const miss = [];
  for (const [save, fn, addr, hit] of PLANTS) {
    const cs = SETS[save];
    const names = Object.keys(cs.index().cases);
    const name = names.find(n => cs.index().cases[n].fn === fn && runCase(cs, n).diffs === 0);
    assert.ok(name, `${save} ${fn}: no case with 0 differences`);
    const r = runCase(cs, name, R => {
      const f = R.ports.get(addr);
      R.ports.set(addr, (R2, ecx, ...a) => hit(R2, a, ecx >>> 0, f(R2, ecx, ...a) >>> 0));
    });
    console.log(`# plant ${addr.toString(16).padStart(8, '0')} in ${name}: diffs ${r.diffs}${r.stopped ? ' stopped ' + r.stopped : ''}`);
    if (r.stopped || !(r.diffs > 0)) miss.push(`${name}: planted fault in ${addr.toString(16)} not reported`);
    checked++;
  }
  assert.deepStrictEqual(miss, []);
  assert.strictEqual(checked, PLANTS.length);
  assert.ok(checked > 0);
});
