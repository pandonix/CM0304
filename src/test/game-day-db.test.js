// W2-DB: the DATABASE process's slot-4 handler 007313d0 and its static
// date's constructor 00436900 (src/game/game-day-db.js, docs/game-day.md
// W2-DB) against the original:
//  - the day's one step of 007313d0 (save 222, w2steps record 18) gives 0
//    differences with every port registered (w2s_steps.js);
//  - the variants of that step the original ran with changed inputs
//    (tools/game-oracle/w2db_cases.py: the database's date on the static
//    date, before and after the first call; day or year one off; +0xac
//    clear; first argument 1) give 0 differences and the original's eax;
//  - a fault planted on the path the day takes is reported.
// Heavy (one replay of save 222's day steps and the variants, about a
// minute, 1.4 GB): run it alone through heavy.sh. Skipped without the
// save-derived records (copy/, not in git).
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
const DB = require('../game/game-day-db.js');
const DIR = path.join(W2S.STEPS_DIR, '222');
const VDIR = path.join(ROOT, 'copy', 'game-oracle', 'w2db');
const skip = !fs.existsSync(path.join(DIR, 'index.json')) && 'no ' + DIR;
const vskip = skip || (!fs.existsSync(path.join(VDIR, 'index.json')) && 'no ' + VDIR);
const FUNC = 0x007313d0;
const PRE = 18;
const VARIANTS = ['plain', 'match', 'match2', 'day', 'year', 'flag0', 'arg1'];

test('game-day-db.js: every port has a SPEC entry', () => {
  assert.deepStrictEqual(Object.keys(DB.PORTS).filter(a => !DB.SPEC[a]), []);
  assert.deepStrictEqual(Object.keys(DB.PORTS).map(Number).sort(), [0x00436900, FUNC]);
});

test('save 222: the 007313d0 step gives 0', { skip }, () => {
  const res = W2S.runSave('222', { only: new Set(['007313d0']) });
  assert.deepStrictEqual(res.rows.map(r => `${r.call}/${r.callee} @${r.n} ${r.status} ${r.diffs} ${r.at || ''}${r.error || ''}`),
    [`00996206/007313d0 @${PRE} ok 0 `]);
});

// reverse check on the path the day takes: the static date made with the
// year one later (00436900's argument) leaves .data different
test('save 222: a planted fault in the static date is reported', { skip }, () => {
  const res = W2S.runSave('222', { only: new Set(['007313d0']), plant: R => {
    const f = R.ports.get(0x00436900);
    R.ports.set(0x00436900, (R2, t, a, b, c, d, e) => f(R2, t, a, b, c, d + 1, e));
  } });
  assert.strictEqual(res.rows.length, 1);
  assert.strictEqual(res.rows[0].status, 'diff');
});

// --- the variants -------------------------------------------------------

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

let base = null;
function baseState() {
  if (base) return base;
  base = GS.emptyState();
  const files = fs.readdirSync(DIR).filter(x => /^\d{4}\.cmgs$/.test(x)).sort().slice(0, PRE + 1);
  for (const f of files) GS.applyRecord(base, read(path.join(DIR, f)));
  return base;
}

// our ports from a variant's pre record; the differences from its post
function runVariant(name, plant) {
  const { regAll } = W1S.legSetups(SRC);
  const extra = W2S.gamePorts(SRC);
  const st = cloneState(baseState());
  GS.applyRecord(st, read(path.join(VDIR, name + '-pre.cmgs')));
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
  R.regs = { ebx: 0, esi: 0, edi: 0, ebp: 0 };            // as w2db_cases.py enters
  const eax = R.call(FUNC, meta.ecx >>> 0, ...meta.args.slice(0, 2));
  const got = GS.stateOf(R.m, R.env, before);
  GS.applyRecord(st, read(path.join(VDIR, name + '-post.cmgs')));
  const r = compare(st, got, { limit: 4 });
  const same = GS.sameState(st, got).filter(x => x !== 'mem.stack' && x !== 'mem.teb');
  // slack compared side against side (game-cmp.js rule 3, W2-SLK; as
  // w2s_steps.js diffCount): slack_nonzero is for information only
  const n = r.blocks_only_a + r.blocks_only_b + r.size_differs + r.live_bytes + r.slack_differs
    + r.dead_bytes_differ + r.data_bytes + same.length;
  return { diffs: n, first: r.first, same, eax: eax >>> 0, want: st.meta.eax >>> 0 };
}

test('the original\'s variants of the 007313d0 step give 0 and its eax', { skip: vskip }, () => {
  const idx = JSON.parse(fs.readFileSync(path.join(VDIR, 'index.json'), 'utf8'));
  assert.deepStrictEqual(idx.variants.plain.same_as_record, []);        // the case tool reran the day's step
  const bad = [];
  for (const v of VARIANTS) {
    const r = runVariant(v);
    if (r.diffs || r.eax !== r.want) bad.push(`${v}: ${r.diffs} ${JSON.stringify(r.first)} ${r.same} eax ${r.eax.toString(16)}/${r.want.toString(16)}`);
  }
  assert.deepStrictEqual(bad, []);
});

// reverse check on the nations' branch: one id of the port's list wrong
test('a planted fault in the nations\' branch is reported', { skip: vskip }, () => {
  const old = DB.NATIONS[3];
  DB.NATIONS[3] = old + 1;
  let r;
  try { r = runVariant('match2'); } finally { DB.NATIONS[3] = old; }
  assert.ok(r.diffs > 0, 'the planted fault was not reported');
});
