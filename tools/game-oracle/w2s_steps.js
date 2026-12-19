#!/usr/bin/env node
// W2-MAP: our ports against the advance-one-day steps (w2a_steps.py).
//
// The step snapshots (copy/game-oracle/w2steps/<save>[-tag]/NNNN.cmgs,
// index.json) are replayed once, front to back. At each step's `pre` record
// the step's callee runs on a copy of the state with every port registered
// (W1's full registration, w1s_steps.js legSetups().regAll, plus every
// src/game module's PORTS not in it), the register shadow seeded from the
// record's callee-saved registers (W1-Z9). At the step's `post` record the
// result is compared as w1s_steps.js does (game-cmp.js rules, game-state
// sameState without stack and TEB, and the low byte of eax: the slot
// handlers return a status in al).
//
// Per step: ok (0 differences), diff, stopped (the first function nobody
// ported yet, named), error (anything else), or no-post.
//
// usage (from the repository root; heavy: heavy.sh):
//   node tools/game-oracle/w2s_steps.js [--save NAME[-TAG]]... [--only CALLEE,...]
//        [--src DIR] [--out DIR] [--no-regs] [--level N]
//   --level N: only steps of level <= N (0 main-loop pass, 1 delivery, 2 handler call)
//   --fill-dead: fill the stack below esp with 0xcd (default: keep the original's
//     dead bytes, which are part of the step's input like memory)
//   node tools/game-oracle/w2s_steps.js --write-baseline RUN_JSON
//     writes w2s-base222.tsv: the keys of the steps that are ok in RUN_JSON
//   node tools/game-oracle/w2s_steps.js --list-ports [--src DIR]
//     every port address the runner registers (one per line), for build_w2_ledger.py
// Output: one row per step (stdout, TSV) and copy/game-oracle/w2s/run/<save>.json.
'use strict';
const fs = require('fs');
const path = require('path');
const W1S = require('./w1s_steps.js');

const ROOT = path.join(__dirname, '..', '..');
const STEPS_DIR = path.join(ROOT, 'copy', 'game-oracle', 'w2steps');

function hx(v) { return (v >>> 0).toString(16).padStart(8, '0'); }
const BASELINE = path.join(__dirname, 'w2s-base222.tsv');

// The committed baseline: the keys of the save-222 steps that give 0
// differences (call/callee#k, k = the k-th time that call site is a step).
function readBaseline(file = BASELINE) {
  if (!fs.existsSync(file)) return null;
  const out = new Set();
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!line || line.startsWith('#') || line.startsWith('key')) continue;
    out.add(line.split('\t')[0]);
  }
  return out;
}
function writeBaseline(runJson, file = BASELINE) {
  const res = JSON.parse(fs.readFileSync(runJson, 'utf8'));
  const ok = [...W1S.keyed(res.rows)].filter(([, r]) => r.status === 'ok').map(([k]) => k);
  const head = '# W2-MAP: the save-222 day steps (w2a_steps.py) that give 0 differences with our ports\n'
    + '# (written by w2s_steps.js --write-baseline; src/test/game-day-steps.test.js fails when one stops). Step keys only.\n';
  fs.writeFileSync(file, head + 'key\n' + ok.map(k => k + '\n').join(''));
  return ok.length;
}

// every PORTS table of src/game (ports a module marks pending in its SPEC
// are left out)
function gamePorts(SRC) {
  const out = {};
  const dir = path.join(SRC, 'game');
  for (const f of fs.readdirSync(dir).filter(x => x.endsWith('.js')).sort()) {
    let M;
    try { M = require(path.join(dir, f)); } catch (e) { continue; }
    if (!M || !M.PORTS || typeof M.PORTS !== 'object') continue;
    for (const [a, fn] of Object.entries(M.PORTS)) {
      if (typeof fn !== 'function') continue;
      if (M.SPEC && M.SPEC[a] && M.SPEC[a].pending) continue;
      if (!(a in out)) out[a] = fn;
    }
  }
  return out;
}

function registrar(SRC) {
  const { regAll } = W1S.legSetups(SRC);
  const extra = gamePorts(SRC);
  return R => {
    regAll(R);
    for (const [a, f] of Object.entries(extra)) if (!R.ports.has(Number(a))) R.ports.set(Number(a), f);
  };
}

function saves() {
  if (!fs.existsSync(STEPS_DIR)) return [];
  return fs.readdirSync(STEPS_DIR).filter(s => fs.existsSync(path.join(STEPS_DIR, s, 'index.json'))).sort();
}

function startCopy(st) {
  return Object.assign({}, st, {
    files: new Map([...st.files].map(([k, o]) => [k, Object.assign({}, o, { data: o.data.slice() })])),
  });
}

function diffCount(r, same, eaxBad) {
  return r.blocks_only_a + r.blocks_only_b + r.size_differs + r.live_bytes + r.slack_nonzero[0] + r.slack_nonzero[1]
    + r.dead_bytes_differ + r.data_bytes + same.length + (eaxBad ? 1 : 0);
}

function runSave(save, opts = {}) {
  const SRC = opts.src || path.join(ROOT, 'src');
  const T = require(path.join(SRC, 'test', 'game-trace.js'));
  const GS = require(path.join(SRC, 'game', 'game-state.js'));
  const { compare } = require(path.join(SRC, 'game', 'game-cmp.js'));
  const reg = registrar(SRC);
  const dir = path.join(STEPS_DIR, save);
  const idx = GS.stepIndex(dir).records;
  const files = fs.readdirSync(dir).filter(x => /^\d{4}\.cmgs$/.test(x)).sort();
  if (files.length !== idx.length) throw new Error(`${save}: ${files.length} files, ${idx.length} index records`);
  const postOf = new Map();
  idx.forEach((r, i) => { if (r.kind === 'post') postOf.set(r.pre, i); });
  let portedSet = null;
  const rows = [];
  const open = new Map();
  const t0 = Date.now();
  const st = GS.emptyState();
  for (let i = 0; i < files.length; i++) {
    GS.applyRecord(st, GS.decode(new Uint8Array(fs.readFileSync(path.join(dir, files[i])))));
    const rec = idx[i];
    if (rec.kind === 'pre') {
      if (opts.only && !opts.only.has(rec.callee)) continue;
      if (opts.level !== undefined && rec.level > opts.level) continue;
      const row = { save, n: i, post: postOf.has(i) ? postOf.get(i) : null, level: rec.level, func: rec.func,
        call: rec.call, callee: rec.callee, pass: rec.pass, date: (rec.date || []).join('-'), status: null, diffs: null, first: [] };
      rows.push(row);
      if (row.post === null) { row.status = 'no-post'; continue; }
      const t = Date.now();
      const meta = st.meta;
      const esp = meta.esp - 4;
      const callee = parseInt(rec.callee, 16);
      let res;
      const before = startCopy(st);
      try {
        const R = T.runtimeAt(before, esp, undefined, opts.fillDead !== true);
        const teb = before.regions.teb;
        if (teb && teb.len) R.m.addSegment(teb.lo, teb.buf.slice(0, teb.len));
        reg(R);
        if (!portedSet) portedSet = new Set(R.ports.keys());
        if (!R.ports.has(callee)) throw new Error('0x' + rec.callee + ' not ported');
        const seed = W1S.seedRegs(meta, opts);
        if (seed) R.regs = seed;
        if (opts.plant) opts.plant(R, row);
        const eax = R.call(callee, meta.ecx, ...meta.args.slice(0, 6));
        res = { R, eax };
      } catch (e) {
        const msg = String(e && e.message || e);
        res = { err: msg, stopped: /not ported/.test(msg) };
      }
      if (res.err) {
        row.status = res.stopped ? 'stopped' : 'error';
        row.error = res.err.slice(0, 200);
        const m = /0x([0-9a-f]{8}) not ported/.exec(res.err);
        if (m) row.at = m[1];
        row.ms = Date.now() - t;
        continue;
      }
      open.set(row.post, { row, got: GS.stateOf(res.R.m, res.R.env, before), eax: res.eax, ms: Date.now() - t });
    } else if (rec.kind === 'post' && open.has(i)) {
      const { row, got, eax, ms } = open.get(i);
      open.delete(i);
      const r = compare(st, got, { limit: 8 });
      const same = GS.sameState(st, got).filter(x => x !== 'mem.stack' && x !== 'mem.teb');
      const eaxBad = ((eax ?? 0) & 0xff) !== (st.meta.eax & 0xff);
      row.diffs = diffCount(r, same, eaxBad);
      row.status = row.diffs ? 'diff' : 'ok';
      row.ms = ms;
      if (row.diffs) {
        row.detail = { live_bytes: r.live_bytes, data_bytes: r.data_bytes, blocks_only_a: r.blocks_only_a,
          blocks_only_b: r.blocks_only_b, size_differs: r.size_differs, same,
          eax: eaxBad ? [hx(st.meta.eax), hx(eax)] : null,
          by_label: Object.fromEntries(Object.entries(r.by_label).slice(0, 12)) };
        row.first = r.first.slice(0, 5);
      }
    }
  }
  return { save, records: idx.length, seconds: Math.round((Date.now() - t0) / 1000), ports: portedSet ? portedSet.size : 0, rows };
}

const COLS = ['save', 'n', 'post', 'level', 'func', 'call', 'callee', 'pass', 'date', 'status', 'diffs', 'ms', 'at', 'first'];
function tsvRow(r) {
  return COLS.map(c => c === 'first' ? (r.error || (r.first || []).slice(0, 3).join(' | ')) : r[c] === null || r[c] === undefined ? '' : r[c]).join('\t');
}

function listPorts(SRC) {
  // a bare runtime to register into
  const R = { ports: new Map(), register(t) { for (const [a, f] of Object.entries(t)) this.ports.set(Number(a), f); return this; },
    port(a) { const f = this.ports.get(a); if (!f) throw new Error('0x' + a.toString(16) + ' not ported'); return f; } };
  registrar(SRC)(R);
  return [...R.ports.keys()].sort((a, b) => a - b).map(hx);
}

function main() {
  const argv = process.argv.slice(2);
  const opt = { saves: [], src: null, only: null, out: path.join(ROOT, 'copy', 'game-oracle', 'w2s', 'run') };
  let list = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--save') opt.saves.push(argv[++i]);
    else if (a === '--src') opt.src = path.resolve(argv[++i]);
    else if (a === '--only') opt.only = new Set(argv[++i].split(','));
    else if (a === '--out') opt.out = path.resolve(argv[++i]);
    else if (a === '--no-regs') opt.regs = false;
    else if (a === '--level') opt.level = Number(argv[++i]);
    else if (a === '--fill-dead') opt.fillDead = true;
    else if (a === '--list-ports') list = true;
    else if (a === '--write-baseline') {
      const f = path.resolve(argv[++i]);
      console.log(`${BASELINE}: ${writeBaseline(f)} steps`);
      return;
    }
    else throw new Error('unknown argument ' + a);
  }
  if (list) {
    for (const a of listPorts(opt.src || path.join(ROOT, 'src'))) console.log(a);
    return;
  }
  const names = opt.saves.length ? opt.saves : saves();
  fs.mkdirSync(opt.out, { recursive: true });
  console.log(COLS.join('\t'));
  for (const s of names) {
    const res = runSave(s, opt);
    for (const r of res.rows) console.log(tsvRow(r));
    fs.writeFileSync(path.join(opt.out, s + '.json'), JSON.stringify(res, null, 1));
    const by = {};
    for (const r of res.rows) by[r.status] = (by[r.status] || 0) + 1;
    console.error(`# ${s}: ${res.records} records, ${res.rows.length} steps in ${res.seconds}s, ${res.ports} ports ${JSON.stringify(by)}`);
  }
}

module.exports = { runSave, listPorts, gamePorts, saves, readBaseline, writeBaseline, BASELINE, STEPS_DIR };
if (require.main === module) main();
