// W2-CDUE: CONTRACT_MANAGER's due-entry handler 005ddfb0 and the small
// functions under it (src/game/game-day-cdue.js; docs/game-day.md,
// W2-CDUE) against the original:
//  - save 222's CONTRACT steps (005df060 L1, 005ddfb0 L2) and the GAME
//    steps that broadcast to it: the steps whose 005ddfb0 calls change
//    nothing give 0 with 005ddfb0 run as ported (eax in full); the others
//    stop at the big functions under it, not ported yet (STOPS);
//  - each call the original makes inside the 005ddfb0 calls of the
//    functions recorded by tools/game-oracle/w2cdue_cases.py runs our port
//    from the same state (the whole of eax compared): 0 differences, or a
//    stop where listed;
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
const CDUE = require('../game/game-day-cdue.js');
const Rt = require('../game/game-rt.js');

const u32 = v => v >>> 0;
const hx = a => (+a).toString(16).padStart(8, '0');
const MINE = new Set(Object.keys(CDUE.PORTS).map(hx));
const line = r => `${r.call}/${r.callee} @${r.n}: ${r.status} ${r.at || ''} ${r.error || r.diffs || ''}`;
const has = s => fs.existsSync(path.join(W2S.STEPS_DIR, s, 'index.json'));

test('game-day-cdue.js: every port has a SPEC entry', () => {
  assert.deepStrictEqual(Object.keys(CDUE.PORTS).filter(a => !CDUE.SPEC[a]), []);
});

// ---- the steps ---------------------------------------------------------------
// The CONTRACT L1 steps (005df060) whose 005ddfb0 calls changed nothing in
// the original (no L2 record): 0 with 005ddfb0 run as ported; with the
// midnight step 1330 (W2-CON).
const CON_OK = [56, 788, 1158, 1330, 1522, 1722, 2210, 2250];
// the 005ddfb0 calls that change memory (their L2 pre records) and the
// CONTRACT L1 steps around them: they stop at the functions under
// 005ddfb0 nobody ported yet
const DUE = [25, 57, 701, 789, 903, 1547, 1687];
const STOPS = new Set(['00680150', '006d7270', '005e5ae1', '0069ca50', '00693610', '0069f919', '0064ff5f', '0063feac', '0088f710', '006d6aea', '00758cc0']);  // W2-TRN: past 0078f8b0, 006da2c0; W2-CWG: past 00777320; W2-WAG: past 0077d910, 0077e0d0; W2-CTR: past 0069a510's entry; W2-SCO: past 0068b4b0
// the 12:00 step (005dc790: W2-CDY)
const NOON = 1982;

test('save 222: CONTRACT steps give 0 where 005ddfb0 changes nothing, the others stop below it; GAME steps get past it', { skip: !has('222') && 'no 222' }, () => {
  const rows = W2S.runSave('222', { only: new Set(['005df060', '005ddfb0', '0043f9d0']), eaxFull: true }).rows;
  const con = rows.filter(r => r.callee === '005df060');
  assert.strictEqual(con.length, 14);
  assert.deepStrictEqual(con.filter(r => r.status !== 'ok' && CON_OK.includes(r.n)).map(line), []);
  const due = rows.filter(r => r.callee === '005ddfb0');
  assert.deepStrictEqual(due.map(r => r.n), DUE);
  const bad = rows.filter(r => r.status === 'diff' || r.status === 'error' ||
    (r.status === 'stopped' && (MINE.has(r.at) || r.at === '005ddfb0')));
  assert.deepStrictEqual(bad.map(line), []);
  const stopped = [...con, ...due].filter(r => r.status !== 'ok' && r.n !== NOON);
  assert.deepStrictEqual(stopped.filter(r => !STOPS.has(r.at)).map(line), []);
  assert.strictEqual(con.find(r => r.n === NOON).status, 'ok');
  const by = {};
  for (const r of rows) if (r.status !== 'ok') by[r.at] = (by[r.at] || 0) + 1;
  console.log(JSON.stringify(by));
});

// ---- the calls inside the 005ddfb0 calls (w2cdue_cases.py) -------------------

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

// one replay: the day's records applied in order up to a case's step
function caseSet(save) {
  const DIR = path.join(W2S.STEPS_DIR, save);
  const CDIR = path.join(ROOT, 'copy', 'game-oracle', 'w2cdue');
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
  const n = CDUE.SPEC[fn].args;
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
  // slack compared side against side (game-cmp.js rule 3, W2-SLK)
  const d = r.blocks_only_a + r.blocks_only_b + r.size_differs + r.live_bytes + r.slack_differs
    + r.dead_bytes_differ + r.data_bytes + same.length + eaxBad;
  return { diffs: d, first: r.first, same, eax: eax >>> 0, want: st.meta.eax >>> 0 };
}

// per recorded function: the places it may stop at (a function not listed
// must give 0 differences)
const CASE_STOPS = {};

const CS = caseSet('222');

test('save 222: every recorded call gives 0 differences or stops where listed', { skip: CS.skip }, () => {
  const names = Object.keys(CS.index().cases);
  assert.ok(names.length > 0);
  const bad = [];
  const seen = {};
  for (const name of names) {
    const fn = CS.index().cases[name].fn;
    const r = runCase(CS, name);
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

// ---- 005ddfb0 whole, the functions below it not ported yet spliced -----------
// (w2cdue_cases.py --splice): each 005ddfb0 call that changes memory runs
// as ported from its step's pre record; every call of a function not
// ported, entered while all its callers are ported (the frontier), is
// checked against the original's state at that call (0 differences
// outside the stack) and then replaced by the original's state at its
// return (as w2s_steps.js --splice loads a handler's record: the stack
// only below the call). The end is compared with the step's post record.
const SPL = path.join(ROOT, 'copy', 'game-oracle', 'w2cdue', 'splice');
const splSkip = CS.skip || (!fs.existsSync(path.join(SPL, 'index.json')) && 'no ' + SPL);

function spliceInto(R, st, sp) {
  const m = R.m;
  const h = st.regions.heap;
  m._grow(h.lo + h.len);
  m.heap.bytes.fill(0, h.len);
  m.heap.bytes.set(h.buf.subarray(0, h.len), 0);
  m.arena.brk = st.brk;
  m.arena.sizes = new Map(st.sizes);
  m.arena.free = new Map([...st.free].map(([k, v]) => [k, v.slice()]));
  m.arena.live = st.live;
  if (st.brk - h.lo > m.arena.peak) m.arena.peak = st.brk - h.lo;
  m.data.set(st.regions.data.buf.subarray(0, st.regions.data.len));
  const g = st.regions.stack;
  for (const s of m.segments) {
    if (s.base === 0x0efe0000) continue;
    const lo = Math.max(s.base, g.lo), hi = Math.min(s.base + s.bytes.length, g.lo + g.len, sp >>> 0);
    if (lo < hi) s.bytes.set(g.buf.subarray(lo - g.lo, hi - g.lo), lo - s.base);
  }
  const env = R.env;
  env.tick = st.tick; env.rand = st.rand; env.tm = st.tm; env.nextFind = st.nextFind;
  env.files = new Map([...st.files].map(([k, o]) => [k, Object.assign({}, o, { data: o.data.slice() })]));
  env.finds = new Map([...st.finds].map(([k, v]) => [k, v.map(x => x.slice())]));
  env.vfs.overlay = new Map(st.vfs.overlay);
  env.vfs.deleted = new Set(st.vfs.deleted);
  env.vfs.dirs = new Set(st.vfs.dirs);
}

const diffOf = (want, got, eaxBad) => {
  const r = compare(want, got, { limit: 4 });
  const same = GS.sameState(want, got).filter(x => x !== 'mem.stack' && x !== 'mem.teb');
  return { n: r.blocks_only_a + r.blocks_only_b + r.size_differs + r.live_bytes + r.slack_differs
    + r.dead_bytes_differ + r.data_bytes + same.length + (eaxBad ? 1 : 0), first: r.first, same };
};

let splIdx = null;
// k: the step's pre record; plant(R) after the ports are registered
function runSpliced(k, plant) {
  if (!ports) ports = { regAll: W1S.legSetups(SRC).regAll, extra: W2S.gamePorts(SRC) };
  if (!splIdx) splIdx = JSON.parse(fs.readFileSync(path.join(SPL, 'index.json'), 'utf8'));
  const calls = splIdx.steps[String(k)];
  const st = cloneState(CS.baseState(k));
  const meta = st.meta;
  const esp = (meta.esp - 4) >>> 0;
  const before = Object.assign({}, st, {
    files: new Map([...st.files].map(([q, o]) => [q, Object.assign({}, o, { data: o.data.slice() })])) });
  const R = T.runtimeAt(before, esp, undefined, true);
  const teb = before.regions.teb;
  if (teb && teb.len) R.m.addSegment(teb.lo, teb.buf.slice(0, teb.len));
  ports.regAll(R);
  for (const [a, f] of Object.entries(ports.extra)) if (!R.ports.has(Number(a))) R.ports.set(Number(a), f);
  const bad = [];
  let next = 0;
  for (const fn of new Set(calls.map(c => c.fn))) {
    R.ports.set(parseInt(fn, 16), (R2) => {
      const c = calls[next++];
      if (!c || c.fn !== fn) throw new Error(`step ${k}: call ${next - 1} is ${fn}, the original's is ${c && c.fn}`);
      const pst = cloneState(CS.baseState(k));
      GS.applyRecord(pst, read(path.join(SPL, c.name + '-pre.cmgs')));
      const d = diffOf(pst, GS.stateOf(R2.m, R2.env, before), false);
      if (d.n) bad.push(`${c.name}: ${d.n} differences at entry ${JSON.stringify(d.first)} ${JSON.stringify(d.same)}`);
      GS.applyRecord(pst, read(path.join(SPL, c.name + '-post.cmgs')));
      spliceInto(R2, pst, R2.sp);
      // 0069a510 and 0078f8b0 work on 005ddfb0's local object (E-0x74 ..
      // E-0x10, in its frame above the callee's): its bytes come from the
      // record too (the lists A, B, C in the same frame stay ours)
      if (fn === '0069a510' || fn === '0078f8b0') {
        const g = pst.regions.stack;
        for (let a = u32(esp - 0x74); a < u32(esp - 0x10); a++) R2.m.w8(a, g.buf[a - g.lo]);
      }
      return pst.meta.eax >>> 0;
    });
  }
  if (plant) plant(R);
  const g = meta.regs;
  R.regs = { ebx: g.ebx >>> 0, esi: g.esi >>> 0, edi: g.edi >>> 0, ebp: g.ebp >>> 0, eax: g.eax >>> 0 };
  const eax = R.call(0x005ddfb0, meta.ecx >>> 0, meta.args[0] >>> 0);
  if (next !== calls.length) bad.push(`${next} of ${calls.length} spliced calls made`);
  const post = cloneState(CS.baseState(k));
  const files = fs.readdirSync(path.join(W2S.STEPS_DIR, '222')).filter(x => /^\d{4}\.cmgs$/.test(x)).sort();
  GS.applyRecord(post, read(path.join(W2S.STEPS_DIR, '222', files[k + 1])));
  const d = diffOf(post, GS.stateOf(R.m, R.env, before), (eax >>> 0) !== (post.meta.eax >>> 0));
  return { bad, diffs: d.n, first: d.first, same: d.same, eax: eax >>> 0, want: post.meta.eax >>> 0 };
}

test('save 222: 005ddfb0 whole, the functions below it not ported spliced, gives 0 on its 7 calls', { skip: splSkip }, () => {
  const bad = [];
  for (const k of DUE) {
    const r = runSpliced(k);
    if (r.bad.length || r.diffs) bad.push(`${k}: ${r.diffs} ${JSON.stringify(r.first)} ${JSON.stringify(r.same)} ${r.bad.join('; ')}`);
  }
  assert.deepStrictEqual(bad, []);
});

// ---- reverse checks ------------------------------------------------------------

// the port's source with one change, loaded as a module
function variant(from, to) {
  const file = path.join(__dirname, '..', 'game', 'game-day-cdue.js');
  const src = fs.readFileSync(file, 'utf8');
  assert.ok(src.includes(from), from);
  const mod = { exports: {} };
  new Function('module', 'require', src.replace(from, to)).call({}, mod, p => require(path.join(path.dirname(file), p)));
  return mod.exports.PORTS;
}
const plantAll = P => R => { for (const [a, f] of Object.entries(P)) R.ports.set(Number(a), f); };

// per-call cases, each on a case that gives 0 unplanted: 005d8fe0's
// number one more (eax); 006c98a0's count one more (ax); 00522dc0 leaving
// the inner list's vtable (memory of the object, a heap one when the
// destructor runs on a heap object)
const PLANTS = [
  ['005d8fe0', 0x005d8fe0, (R2, a, ecx, v) => u32(v + 1)],
  ['006c98a0', 0x006c98a0, (R2, a, ecx, v) => u32(v + 1)],
  ['0078fdd0', 0x0078fdd0, (R2, a, ecx, v) => u32(v ^ 1)],
];

test('planted faults in the recorded calls are reported', { skip: CS.skip }, () => {
  for (const [fn, addr, hit] of PLANTS) {
    const names = Object.keys(CS.index().cases);
    const name = names.find(n => CS.index().cases[n].fn === fn && runCase(CS, n).diffs === 0);
    assert.ok(name, `${fn}: no case with 0 differences`);
    const r = runCase(CS, name, R => {
      const f = R.ports.get(addr);
      R.ports.set(addr, (R2, ecx, ...a) => hit(R2, a, ecx >>> 0, f(R2, ecx, ...a) >>> 0));
    });
    assert.ok(!r.stopped && r.diffs > 0, `${name}: planted fault not reported`);
  }
});

test('planted faults in 005ddfb0 are reported by the spliced runs', { skip: splSkip }, () => {
  // the contract's key +0x64 written 1 instead of 0 (before the offers)
  const P1 = variant('m.w32(u32(c + 0x64), 0);', 'm.w32(u32(c + 0x64), 1);');
  // the best offer marked 3 instead of 2 (after the offers)
  const P2 = variant('if (ebx !== 0) m.w8(u32(ebx + 8), 2);', 'if (ebx !== 0) m.w8(u32(ebx + 8), 3);');
  // an offer's value cleared one word off (+0x1c not cleared)
  const P3 = variant('m.w32(u32(it + 0x1c), 0);', ';');
  // reported: a difference, a spliced call out of order or missing, or a
  // call of a function not ported that the original did not make
  const reported = (k, P) => {
    try { const r = runSpliced(k, plantAll(P)); return r.bad.length > 0 || r.diffs > 0; } catch (e) { return true; }
  };
  for (const [tag, P] of [['key', P1], ['best', P2]]) assert.ok(reported(DUE[0], P), `${tag}: not reported`);
  const any = DUE.some(k => reported(k, P3));
  assert.ok(any, '+0x1c: not reported');
});
