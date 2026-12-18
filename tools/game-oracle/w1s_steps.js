#!/usr/bin/env node
// W1-S: every load step whose callee is ported, on every save with step
// snapshots (w1a_steps.py / w1s_steps.py): the port runs from the step's
// `pre` record and its result is compared with the step's `post` record
// (game-cmp.js rules, plus game-state sameState without stack and TEB, plus
// the return value).
//
// Each step runs with the setup of the leg test that owns it (the same
// registration, arguments and return-value check as game-w1d, game-db,
// game-dbf, game-dbg, game-dbh, game-dbi and game-dbk .test.js). A step
// whose callee no leg test runs is tried once with every port registered
// ("other"): it either stops at the first function nobody ported yet
// ("stopped") or runs through and is compared like the others.
//
// The snapshots are replayed once, front to back; a step's port runs when
// its pre record is reached (on a copy) and is compared when its post
// record is reached, so nested steps cost one replay.
//
// usage (from the repository root; heavy for big saves: heavy.sh):
//   node tools/game-oracle/w1s_steps.js [--save NAME]... [--only CALLEE,...]
//        [--src DIR] [--out DIR] [--no-other]
//   --src: load the ports from another copy of src/ (reverse checks)
//   --out: write <save>.json there (default copy/game-oracle/w1s/run)
// Output: one row per step per save (stdout, TSV) and the JSON.
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const STEPS_DIR = path.join(ROOT, 'copy', 'game-oracle', 'steps');

function hx(v) { return (v >>> 0).toString(16).padStart(8, '0'); }

// The leg setups, keyed by callee. args(meta, esp) -> arguments after ecx;
// ret: 'al' (low byte), 'u32' or null (not compared).
function legSetups(SRC) {
  const req = p => require(path.join(SRC, p));
  // A leg whose files are not in this copy of src/ (not committed yet) is
  // left out: its steps are reported 'skipped' with the missing file, and
  // the leg becomes active by itself once its files exist.
  const missing = files => files.find(f => !fs.existsSync(path.join(SRC, f))) || null;
  const Link = req('game/game-db-link.js');
  const Load = req('game/game-load.js');
  const four = m => m.args.slice(0, 4);
  const regD = (() => {
    let ports = null;
    return R => {
      if (!ports) {
        const GT = req('game/game-text.js');
        ports = Object.assign({ 0x009740c0: (R2, _, n) => R2.newMem(n) }, Load.textPorts(GT), req('game/game-stream.js').PORTS,
          req('game/game-files.js').PORTS, req('game/game-cm4.js').PORTS, req('game/game-util.js').PORTS,
          req('game/game-folders.js').PORTS, Load.PORTS);
      }
      R.register(ports);
    };
  })();
  const regE = R => Link.register(R, req('test/game-db-standins.js').STAND_INS);
  const regF = R => Link.register(R);
  const regG = R => Link.register(R, req('game/game-db-names.js').PORTS);
  const regH = R => { R.register(Load.PORTS); Link.register(R); };
  const regI = R => req('test/game-dbi-link.js').register(R);
  const regK = R => req('test/game-dbk-link.js').register(R);
  const S = {};
  const put = (leg, reg, callees, args, ret, files = []) => {
    const absent = missing(files);
    for (const c of callees) S[c] = { leg, reg, args, ret, absent };
  };
  // W1-D: the .cm4 unpack (a by-value struct on the stack) and GAME:load's own steps
  put('D', regD, ['0099b730'], (m, esp) => [m.args[0], m.args[1], esp + 0xc, esp + 0x48], 'al');
  put('D2', regD, ['00437d30'], m => m.args.slice(0, 4), null);
  put('D2', regD, ['0043ac70'], m => m.args.slice(0, 1), null);
  put('D2', regD, ['00435ec0'], m => m.args.slice(0, 1), 'al');
  put('D2', regD, ['00994f90'], m => m.args.slice(0, 3), 'al');
  put('D2', regD, ['0061c970'], () => [], 'al');
  // the stream open: the file type is a 0x10-byte struct passed by value at
  // esp+0xc, mode, version and extra follow it (as game-w1d-spec.js 009750a0)
  put('D', regD, ['009750a0'], (m, esp, R) => [m.args[0], m.args[1], esp + 0xc,
    R.m.u32(esp + 0x1c), R.m.u32(esp + 0x20), R.m.u32(esp + 0x24)], 'al');
  // W1-E: the pool, the person holder, emptying the tables, the small tables
  put('E', regE, ['0071d440', '00791550'], m => m.args.slice(0, 1), 'u32');
  put('E', regE, ['00740ef0'], () => [], 'al');
  put('E', regE, ['00742600', '00743a20', '00743e20', '00744220', '00744620', '00745640', '00745a40', '00747a40',
    '00746240', '00747e40', '00745230', '00747630', '00747230', '00746e40', '00746640', '00748630', '00748a20',
    '00748e10', '00749200', '00749610'], four, 'al');
  // W1-F: CITY, CLUB, COMP, NATION, STADIUM
  put('F', regF, ['00743220', '00742e10', '00743620', '00744a20', '00745e40'], four, 'al');
  // W1-G: the three PERSON_NAME tables
  put('G', regG, ['00744e30'], four, 'al');
  // W1-H: TEAM, people
  put('H', regH, ['00746a40', '00742a00'], four, 'al');
  // W1-I: lang index, language names
  put('I', regI, ['0072fce0', '0072e070'], four, 'al', ['test/game-dbi-link.js', 'game/game-db-lang.js']);
  // W1-K: the match event configuration
  put('K', regK, ['008ef950'], () => [], 'al', ['test/game-dbk-link.js', 'game/game-events-cfg.js']);
  // every port (for steps no leg test runs); E's stand-ins only where no port
  const regAll = R => {
    const J1 = {};
    for (const f of ['game-rules-base', 'game-rules-settings', 'game-rules-transfer', 'game-rules-nations']) {
      const p = path.join(SRC, 'game', f + '.js');
      if (!fs.existsSync(p)) continue;
      const mod = require(p);
      for (const [a, fn] of Object.entries(mod.PORTS)) if (!(mod.SPEC && mod.SPEC[a] && mod.SPEC[a].pending)) J1[a] = fn;
    }
    regD(R);
    const opt = f => (fs.existsSync(path.join(SRC, f)) ? req(f) : {});
    const extra = Object.assign({}, J1, req('game/game-db-names.js').PORTS, opt('test/game-dbk-link.js').EXTRA,
      opt('game/game-events-cfg.js').PORTS);
    R.register(Load.PORTS);
    Link.register(R, extra);
    const SI = req('test/game-db-standins.js').STAND_INS;
    for (const [a, f] of Object.entries(SI)) { try { R.port(+a); } catch (e) { R.register({ [a]: f }); } }
  };
  // every port the runtime has no port for yet (a leg's own registration
  // first, so its stand-ins and choices win)
  const fillAll = R => {
    const T = new (R.constructor)(R.m, R.env, R.sp);
    regAll(T);
    for (const [a, f] of T.ports) if (!R.ports.has(a)) R.ports.set(a, f);
  };
  // W1-J1: the rule-group settings step, every port registered. Its ports
  // copy dead stack bytes (their frame residue, as the original does), so
  // the stack below esp keeps the original's bytes here instead of the
  // 0xcd fill (w1j1_frame.js checks those residues per call).
  put('J1', regAll, ['007aff50'], m => m.args.slice(0, 1), 'al',
    ['game/game-rules-base.js', 'game/game-rules-settings.js']);
  S['007aff50'].keepDead = true;
  return { S, regAll, fillAll };
}

function saves() {
  if (!fs.existsSync(STEPS_DIR)) return [];
  return fs.readdirSync(STEPS_DIR).filter(s => fs.existsSync(path.join(STEPS_DIR, s, 'index.json'))).sort();
}

// The state the port starts from: runtimeAt copies the regions and maps;
// the files' buffers are copied here too, so the replay is never touched.
function startCopy(st) {
  return Object.assign({}, st, {
    files: new Map([...st.files].map(([k, o]) => [k, Object.assign({}, o, { data: o.data.slice() })])),
  });
}

function diffCount(r, same, eaxBad) {
  return r.blocks_only_a + r.blocks_only_b + r.size_differs + r.live_bytes + r.slack_nonzero[0] + r.slack_nonzero[1]
    + r.dead_bytes_differ + r.data_bytes + same.length + (eaxBad ? 1 : 0);
}

// Run every step of one save. opts: { src, only: Set of callees, other: bool, log }
function runSave(save, opts = {}) {
  const SRC = opts.src || path.join(ROOT, 'src');
  const T = require(path.join(SRC, 'test', 'game-trace.js'));
  const GS = require(path.join(SRC, 'game', 'game-state.js'));
  const { compare } = require(path.join(SRC, 'game', 'game-cmp.js'));
  const { S, regAll, fillAll } = legSetups(SRC);
  const dir = path.join(STEPS_DIR, save);
  const idx = GS.stepIndex(dir).records;
  const postOf = new Map();
  idx.forEach((r, i) => { if (r.kind === 'post') postOf.set(r.pre, i); });
  const rows = [];
  const open = new Map();          // post record -> { row, got, eax, setup }
  const t0 = Date.now();
  GS.replaySteps(dir, Infinity, (i, st) => {
    const rec = idx[i];
    if (rec.kind === 'pre') {
      const setup = S[rec.callee];
      if (opts.only && !opts.only.has(rec.callee)) return;
      const row = { save, n: i, post: postOf.has(i) ? postOf.get(i) : null, func: rec.func, call: rec.call,
        callee: rec.callee, pass: rec.pass, leg: setup ? setup.leg : 'other', status: null, diffs: null, first: [] };
      rows.push(row);
      if (row.post === null) { row.status = 'no-post'; return; }
      if (setup && setup.absent) { row.status = 'skipped'; row.error = 'leg module absent: ' + setup.absent; return; }
      if (!setup && opts.other === false) { row.status = 'skipped'; return; }
      const t = Date.now();
      const meta = st.meta;
      const esp = meta.esp - 4;                   // as at the callee's entry
      // One attempt: the leg's own registration (reg), or every port.
      // A leg step that stops at a function the leg test does not register
      // (another leg's port, reached only on some saves, e.g. a shared
      // vftable slot) is run again with every port registered, as in the
      // game; the row then says via 'all'.
      const attempt = reg => {
        const before = startCopy(st);
        const R = T.runtimeAt(before, esp, undefined, !!(setup && setup.keepDead));
        // the thread block too (fs:[0], the SEH chain head that J1's ports
        // link their frames into; game-rules-replay.js does the same)
        const teb = before.regions.teb;
        if (teb && teb.len) R.m.addSegment(teb.lo, teb.buf.slice(0, teb.len));
        try {
          reg(R);
          if (opts.plant) opts.plant(R, row);
          const a = setup ? setup.args(meta, esp, R) : meta.args.slice(0, 6);
          const eax = R.call(parseInt(rec.callee, 16), meta.ecx, ...a);
          return { R, before, eax };
        } catch (e) {
          const msg = String(e && e.message || e);
          return { err: msg, stopped: /not ported/.test(msg) };
        }
      };
      let res = attempt(setup ? setup.reg : regAll);
      if (res.err && res.stopped && setup && setup.reg !== regAll) {
        const again = attempt(R => { setup.reg(R); fillAll(R); });
        if (!again.err || !again.stopped || again.err !== res.err) { row.via = 'all'; res = again; }
      }
      if (res.err) {
        row.status = res.stopped ? 'stopped' : 'error';
        row.error = res.err.slice(0, 200);
        row.ms = Date.now() - t;
        return;
      }
      const { R, before, eax } = res;
      open.set(row.post, { row, got: GS.stateOf(R.m, R.env, before), eax, ret: setup ? setup.ret : 'al', ms: Date.now() - t });
    } else if (rec.kind === 'post' && open.has(i)) {
      const { row, got, eax, ret, ms } = open.get(i);
      open.delete(i);
      const r = compare(st, got, { limit: 8 });
      const same = GS.sameState(st, got).filter(x => x !== 'mem.stack' && x !== 'mem.teb');
      const eaxBad = ret === 'al' ? (eax & 0xff) !== (st.meta.eax & 0xff) : ret === 'u32' ? (eax >>> 0) !== (st.meta.eax >>> 0) : false;
      row.diffs = diffCount(r, same, eaxBad);
      row.status = row.diffs ? 'diff' : 'ok';
      row.ms = ms;
      if (row.diffs) {
        row.detail = { blocks_only_a: r.blocks_only_a, blocks_only_b: r.blocks_only_b, size_differs: r.size_differs,
          live_bytes: r.live_bytes, slack_nonzero: r.slack_nonzero, dead_bytes_differ: r.dead_bytes_differ,
          data_bytes: r.data_bytes, same, eax: eaxBad ? [hx(st.meta.eax), hx(eax)] : null,
          by_label: Object.fromEntries(Object.entries(r.by_label).slice(0, 12)) };
        row.first = r.first.slice(0, 5);
      }
    }
    if (opts.log && rec.kind === 'post' && rows.length && rows[rows.length - 1].status) { /* progress kept quiet */ }
  });
  return { save, records: idx.length, seconds: Math.round((Date.now() - t0) / 1000), rows };
}

const COLS = ['save', 'n', 'post', 'func', 'call', 'callee', 'pass', 'leg', 'status', 'diffs', 'ms', 'via', 'first'];
function tsvRow(r) {
  return COLS.map(c => c === 'first' ? (r.error || (r.first || []).slice(0, 3).join(' | ')) : r[c] === null || r[c] === undefined ? '' : r[c]).join('\t');
}

function main() {
  const argv = process.argv.slice(2);
  const opt = { saves: [], src: null, only: null, out: path.join(ROOT, 'copy', 'game-oracle', 'w1s', 'run'), other: true };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--save') opt.saves.push(argv[++i]);
    else if (a === '--src') opt.src = path.resolve(argv[++i]);
    else if (a === '--only') opt.only = new Set(argv[++i].split(','));
    else if (a === '--out') opt.out = path.resolve(argv[++i]);
    else if (a === '--no-other') opt.other = false;
    else throw new Error('unknown argument ' + a);
  }
  const list = opt.saves.length ? opt.saves : saves();
  fs.mkdirSync(opt.out, { recursive: true });
  console.log(COLS.join('\t'));
  for (const s of list) {
    const res = runSave(s, opt);
    for (const r of res.rows) console.log(tsvRow(r));
    fs.writeFileSync(path.join(opt.out, s + '.json'), JSON.stringify(res, null, 1));
    const by = {};
    for (const r of res.rows) by[r.status] = (by[r.status] || 0) + 1;
    console.error(`# ${s}: ${res.rows.length} steps in ${res.seconds}s ${JSON.stringify(by)}`);
  }
}

module.exports = { runSave, saves, legSetups, STEPS_DIR };
if (require.main === module) main();
