// W2-ITEM: the news items' vf 0x48 (00586b10, 00583ca0) and what they
// reach (src/game/game-day-item.js; docs/game-day.md, W2-ITEM) against the
// original:
//  - the NEWS steps (0064b460) of save 222 and 222-d226 and the GAME steps
//    that broadcast to NEWS get past both vf 0x48 (STEPS below);
//  - each call the original makes inside the NEWS steps of the functions
//    recorded by tools/game-oracle/w2item_cases.py runs our port from the
//    same state (the whole of eax compared, entry eax from the record): 0
//    differences, or a stop where listed (CASE_STOPS);
//  - faults planted on paths the days take are reported.
// Heavy (replays of the days' records; about 1.5 GB): run it alone through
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
const ITEM = require('../game/game-day-item.js');
const Rt = require('../game/game-rt.js');

const u32 = v => v >>> 0;
const hx = a => (+a).toString(16).padStart(8, '0');
const MINE = new Set(Object.keys(ITEM.PORTS).map(hx));
const line = r => `${r.call}/${r.callee} @${r.n}: ${r.status} ${r.at || ''} ${r.error || r.diffs || ''}`;
const has = s => fs.existsSync(path.join(W2S.STEPS_DIR, s, 'index.json'));

test('game-day-item.js: every port has a SPEC entry', () => {
  assert.deepStrictEqual(Object.keys(ITEM.PORTS).filter(a => !ITEM.SPEC[a]), []);
});

// ---- the steps ---------------------------------------------------------------
// After W2-ITEM (hand-back): per save, the NEWS steps (0064b460) and the GAME
// steps (0043f9d0) that broadcast to it. Every NEWS step gives 0 or stops at
// a function not in this file and not 00586b10 / 00583ca0; ok lists the
// NEWS steps that must give 0. GAME steps: none stops at a port of this file
// or at the two vf 0x48.
const STEPS = {
  '222': { newsOk: [500, 698, 844, 1132, 1792, 2268] },
  // 222-d226: all 35 give 0 since W2-TOF ported 006c63a0 (before: 576 only,
  // the other 34 stopped in 00583ca0 at 006c63a0)
  '222-d226': { newsOk: [576, 1344, 1396, 1422, 1470, 1494, 1526, 1556, 1584, 1610, 1640, 1692, 1768, 1798,
    1824, 1862, 1894, 1918, 1948, 1968, 1988, 2010, 2046, 2200, 2212, 2228, 2244, 2262, 2296, 2308, 2328, 2348,
    2360, 2382, 2414] },
};
const VF48 = new Set(['00586b10', '00583ca0']);

for (const save of Object.keys(STEPS)) {
  test(`save ${save}: the NEWS steps get past the items' vf 0x48`, { skip: !has(save) && 'no ' + save }, () => {
    const res = W2S.runSave(save, { only: new Set(['0064b460', '0043f9d0']) });
    const news = res.rows.filter(r => r.callee === '0064b460');
    assert.ok(news.length > 0);
    const bad = res.rows.filter(r => r.status === 'diff' || r.status === 'error' ||
      (r.status === 'stopped' && (MINE.has(r.at) || VF48.has(r.at))));
    assert.deepStrictEqual(bad.map(line), []);
    const want = STEPS[save].newsOk;
    assert.deepStrictEqual(news.filter(r => r.status === 'ok').map(r => r.n), want);
    const stop = STEPS[save].stop;
    assert.deepStrictEqual(news.filter(r => r.status !== 'ok' && r.at !== stop).map(line), []);
    const by = {};
    for (const r of res.rows) if (r.status !== 'ok') by[r.at] = (by[r.at] || 0) + 1;
    console.log(save, JSON.stringify(by));
  });
}

// ---- the calls inside the NEWS steps (w2item_cases.py) -----------------------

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
  const CDIR = path.join(ROOT, 'copy', 'game-oracle', 'w2item', save);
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
  const n = ITEM.SPEC[fn].args;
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
const CASE_STOPS = {
  '222': {},
  '222-d226': {},                 // W2-TOF: 00583ca0 no longer stops at 006c63a0
};

const SETS = { '222': caseSet('222'), '222-d226': caseSet('222-d226') };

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

// reverse checks on paths the days take, each on a case that gives 0
// differences unplanted: 00586b10's result plus 0x100 (eax above al);
// 00755590's byte read one off (00776b20's eax through it); 0076f0a0 under
// 005e0440 writing the item list's count +0x68 one more (memory).
const PLANTS = [
  ['222', '00586b10', 0x00586b10, (R2, a, ecx, v) => u32(v + 0x100)],
  ['222', '00776b20', 0x00755590, (R2, a, ecx, v) => u32(v ^ 1)],
  ['222', '005e0440', 0x0076f0a0, (R2, a, ecx, v) => { R2.m.w16(u32(ecx + 0x68), R2.m.u16(u32(ecx + 0x68)) + 1); return v; }],
];

test('planted faults are reported', { skip: SETS['222'].skip }, () => {
  let checked = 0;
  for (const [save, fn, addr, hit] of PLANTS) {
    const cs = SETS[save];
    const names = Object.keys(cs.index().cases);
    const name = names.find(n => cs.index().cases[n].fn === fn && runCase(cs, n).diffs === 0);
    assert.ok(name, `${save} ${fn}: no case with 0 differences`);
    const r = runCase(cs, name, R => {
      const f = R.ports.get(addr);
      R.ports.set(addr, (R2, ecx, ...a) => hit(R2, a, ecx >>> 0, f(R2, ecx, ...a) >>> 0));
    });
    assert.ok(!r.stopped && r.diffs > 0, `${name}: planted fault not reported`);
    checked++;
  }
  assert.strictEqual(checked, PLANTS.length);
  assert.ok(checked > 0);
});
