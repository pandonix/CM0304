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
//        [--src DIR] [--out DIR] [--no-other] [--no-regs]
//   --src: load the ports from another copy of src/ (reverse checks)
//   --no-regs: do not seed the register shadow from the pre records (W1-Z9)
//   --out: write <save>.json there (default copy/game-oracle/w1s/run)
// Output: one row per step per save (stdout, TSV) and the JSON.
//
//   node tools/game-oracle/w1s_steps.js --write-baseline [RUN_JSON]
// (W1-S3) writes BASELINE (tools/game-oracle/w1s-base222.tsv): the keys of
// the steps that give 0 differences in RUN_JSON (default: the 222 run in
// copy/game-oracle/w1s/run/222.json). Step keys only (call address, callee,
// pass through that call site), no save data. Regenerate only on purpose:
// src/test/game-steps-multi.test.js fails when a listed step stops giving 0.
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const STEPS_DIR = path.join(ROOT, 'copy', 'game-oracle', 'steps');

function hx(v) { return (v >>> 0).toString(16).padStart(8, '0'); }
const RET_MASK = { al: 0xff, u8: 0xff, u16: 0xffff, u32: 0xffffffff };
const BASELINE = path.join(__dirname, 'w1s-base222.tsv');

// A step's key: call address and callee, with the pass through that call
// site (the k-th time it is reached; loops) as a third part. Sets r.key.
function keyed(rows) {
  const seen = {};
  const out = new Map();
  for (const r of rows) {
    const b = r.call + '/' + r.callee;
    seen[b] = (seen[b] || 0) + 1;
    r.key = `${b}#${seen[b]}`;
    out.set(r.key, r);
  }
  return out;
}

// the committed baseline: step key -> leg
function readBaseline(file = BASELINE) {
  if (!fs.existsSync(file)) return null;
  const out = new Map();
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!line || line.startsWith('#') || line.startsWith('key\t')) continue;
    const [k, leg] = line.split('\t');
    out.set(k, leg);
  }
  return out;
}
function writeBaseline(runJson, file = BASELINE) {
  const res = JSON.parse(fs.readFileSync(runJson, 'utf8'));
  if (res.save !== '222') throw new Error('the baseline is written from the 222 run, not ' + res.save);
  const ok = [...keyed(res.rows)].filter(([, r]) => r.status === 'ok');
  const head = '# W1-S3: the save-222 steps that give 0 differences (written by w1s_steps.js --write-baseline;\n'
    + '# src/test/game-steps-multi.test.js fails when one of them stops giving 0). Step keys only.\n';
  fs.writeFileSync(file, head + 'key\tleg\n' + ok.map(([k, r]) => `${k}\t${r.leg}\n`).join(''));
  return ok.length;
}

// The leg setups, keyed by callee. args(meta, esp) -> arguments after ecx;
// ret: 'al' / 'u8' (low byte), 'u16', 'u32' or null (not compared).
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
  // every port (for steps no leg test runs); E's stand-ins only where no port.
  // W1-S3: the later legs' ports too, in the order their link files stack
  // them (game-dbj2-link.js: J1, names, K, stand-ins, J2; then J3, J4 with
  // its text-read frame kept, L, M1), each only if its files are there.
  const has = files => !missing(files);
  const regAll = R => {
    regD(R);
    if (has(['test/game-dbj2-link.js', 'game/game-rules-groups.js'])) {
      req('test/game-dbj2-link.js').register(R);
    } else {
      const J1 = {};
      for (const f of ['game-rules-base', 'game-rules-settings', 'game-rules-transfer', 'game-rules-nations']) {
        const p = path.join(SRC, 'game', f + '.js');
        if (!fs.existsSync(p)) continue;
        const mod = require(p);
        for (const [a, fn] of Object.entries(mod.PORTS)) if (!(mod.SPEC && mod.SPEC[a] && mod.SPEC[a].pending)) J1[a] = fn;
      }
      const opt = f => (fs.existsSync(path.join(SRC, f)) ? req(f) : {});
      const extra = Object.assign({}, J1, req('game/game-db-names.js').PORTS, opt('test/game-dbk-link.js').EXTRA,
        opt('game/game-events-cfg.js').PORTS);
      R.register(Load.PORTS);
      Link.register(R, extra);
      const SI = req('test/game-db-standins.js').STAND_INS;
      for (const [a, f] of Object.entries(SI)) { try { R.port(+a); } catch (e) { R.register({ [a]: f }); } }
    }
    if (has(['game/game-rules-comps.js'])) R.register(req('game/game-rules-comps.js').PORTS);
    if (has(['test/game-dbj4-link.js', 'game/game-rules-files.js'])) {
      // game-dbj4-link.js's own register would register J2 and J3 again on
      // top of the later ones. (Its text-read wrap, keepStack, is not
      // needed: since W1-DS the 0097f010 adapter keeps its buffer at fixed
      // offsets from its entry esp and does not use R.alloca; W1-X3.)
      R.register(req('game/game-rules-files.js').PORTS);
    }
    if (has(['game/game-db-managers.js'])) R.register(req('game/game-db-managers.js').PORTS);
    if (has(['game/game-db-small-mgrs.js'])) R.register(req('game/game-db-small-mgrs.js').PORTS);
    if (has(['game/game-db-mgrs2.js'])) R.register(req('game/game-db-mgrs2.js').PORTS);
    if (has(['test/game-dbe4-spec.js'])) R.register(req('test/game-dbe4-spec.js').EXTRA);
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

  // W1-S3: the legs committed since W1-S2, each with its leg test's setup
  // (registration, argument count, return width, dead stack kept or not).
  // The return width comes from the leg's SPEC where its test takes it from
  // there. A step runs only if the leg's files are in this copy of src/.
  const specRet = (file, callee) => {
    const p = path.join(SRC, file);
    if (!fs.existsSync(p)) return null;
    const sp = require(p).SPEC[parseInt(callee, 16)];
    return sp ? sp.ret : null;
  };
  const nArgs = n => m => m.args.slice(0, n);
  const lazy = file => R => req(file).register(R);
  // W1-E4 (game-dbe4.test.js): the database load 00749ae0 (both passes:
  // 0043ca92 and the whole DATABASE step 0043c34d), the link pass 007350f0,
  // the fixed-id pass 0072fec0 and the progress callback 00437c70 (every
  // call site: the test runs 00749ced, the others call the same function
  // with the same setup). Six stack words, the low byte of eax.
  put('E4', lazy('test/game-dbe4-spec.js'), ['00749ae0', '007350f0', '0072fec0', '00437c70'], nArgs(6), 'al',
    ['test/game-dbe4-spec.js', 'game/game-db-main.js']);
  // W1-J2 (game-dbj2.test.js): the record-size ctor 007d5000 (dead stack
  // kept), the five group setups 007a6990 and the link pass 00730ae0; four
  // stack words, the width of game-rules-groups.js SPEC.
  const J2F = ['test/game-dbj2-link.js', 'game/game-rules-groups.js'];
  for (const c of ['007d5000', '007a6990', '00730ae0']) {
    put('J2', lazy('test/game-dbj2-link.js'), [c], nArgs(4), specRet('game/game-rules-groups.js', c), J2F);
  }
  if (S['007d5000']) S['007d5000'].keepDead = true;
  // J2's load 007b0e80 and body 007b0730: its test splices four callees
  // from the original's snapshots (W1-J1's 007aff50 among them, for the J1
  // residue); a one-pass replay cannot splice, so here they run with every
  // port (J3's and J4's included), dead stack kept, and are compared whole.
  for (const c of ['007b0e80', '007b0730']) {
    put('J2', regAll, [c], nArgs(4), specRet('game/game-rules-groups.js', c), J2F);
    if (S[c]) S[c].keepDead = true;
  }
  // W1-J3 (game-dbj3.test.js): COMP_MANAGER::load 007d0dd0, one stack word,
  // dead stack kept
  // (a step whose own callee the leg has not ported yet, or marks pending,
  // is the leg's open work: it stays an 'other' step until the port is in)
  const ported = (mod, c) => {
    const p = path.join(SRC, mod);
    if (!fs.existsSync(p)) return true;          // absent: reported 'skipped'
    const M = require(p), a = parseInt(c, 16);
    return !!(M.PORTS && M.PORTS[a]) && !(M.SPEC && M.SPEC[a] && M.SPEC[a].pending);
  };
  if (ported('game/game-rules-comps.js', '007d0dd0')) {
    put('J3', lazy('test/game-dbj3-link.js'), ['007d0dd0'], nArgs(1), 'al',
      ['test/game-dbj3-link.js', 'game/game-rules-comps.js', 'test/game-dbj2-link.js', 'game/game-rules-groups.js']);
    S['007d0dd0'].keepDead = true;
  }
  // W1-J4 (game-dbj4.test.js): the 51 competition files 007aa150 and the
  // manager 007f9e00; three stack words, dead stack kept, SPEC width
  const J4F = ['test/game-dbj4-link.js', 'game/game-rules-files.js', 'test/game-dbj3-link.js', 'game/game-rules-comps.js',
    'test/game-dbj2-link.js', 'game/game-rules-groups.js'];
  for (const c of ['007aa150', '007f9e00']) {
    put('J4', lazy('test/game-dbj4-link.js'), [c], nArgs(3), specRet('game/game-rules-files.js', c), J4F);
    S[c].keepDead = true;
  }
  // W1-L (game-dbl.test.js) and W1-M1 (game-dbm1.test.js) check their whole
  // steps call by call, from the top call's in to out record of a traced
  // run; those top calls are the load steps below, so here they run from
  // the snapshots with the same registration, the SPEC's argument count,
  // width and dead-stack flag.
  const legOf = (leg, link, mod, callees, more = []) => {
    const files = [link, mod, 'test/game-dbj3-link.js', 'game/game-rules-comps.js', 'test/game-dbj2-link.js',
      'game/game-rules-groups.js', ...more];
    const absent = missing(files);
    for (const c of callees.filter(c2 => ported(mod, c2))) {
      const sp = absent ? {} : require(path.join(SRC, mod)).SPEC[parseInt(c, 16)] || {};
      put(leg, lazy(link), [c], nArgs(sp.args || 0), sp.ret || null, files);
      S[c].keepDead = !!sp.keepDead;
    }
  };
  // (W1-S4: L's tactics 006a88d0 is whole since W1-L3)
  legOf('L', 'test/game-dbl-link.js', 'game/game-db-managers.js', ['006578a0', '006d5600', '005d5550', '006a88d0']);
  legOf('M1', 'test/game-dbm1-link.js', 'game/game-db-small-mgrs.js', ['0064f630', '0066d250', '00674d30', '006bf870']);
  // W1-M2 (game-dbm2.test.js): the other 17 manager loads, on top of M1's link
  legOf('M2', 'test/game-dbm2-link.js', 'game/game-db-mgrs2.js', ['006508f0', '005e1d40', '005ecfa0', '005da650',
    '006071b0', '005e00e0', '005eb600', '0061d240', '005e9270', '006df250', '005d7d50', '006a5920', '00606530',
    '006963a0', '00610d40', '006126b0', '00653810'], ['test/game-dbm1-link.js', 'game/game-db-small-mgrs.js']);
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

// W1-Z9: the callee-saved registers of a pre record (ebx, esi, edi, ebp),
// or null when the record has none or seeding is off (opts.regs === false)
const SEED_REGS = ['ebx', 'esi', 'edi', 'ebp'];
function seedRegs(meta, opts = {}) {
  if (opts.regs === false || !meta.regs) return null;
  const out = {};
  for (const r of SEED_REGS) if (meta.regs[r] !== undefined && meta.regs[r] !== null) out[r] = meta.regs[r] >>> 0;
  return Object.keys(out).length ? out : null;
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
          // W1-Z9: the register shadow starts from the original's
          // callee-saved registers at the call (the pre record's 'regs',
          // w1a_steps.py; absent in older snapshots: unknown, as before).
          // They are step input like memory: a callee that pushes one
          // leaves it on the stack (docs/game-heap.md 37, 48, 53).
          const seed = seedRegs(meta, opts);
          if (seed) R.regs = seed;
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
      const w = RET_MASK[ret] || 0;
      const eaxBad = ((eax & w) >>> 0) !== ((st.meta.eax & w) >>> 0);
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
    else if (a === '--no-regs') opt.regs = false;
    else if (a === '--write-baseline') {
      const f = argv[i + 1] ? path.resolve(argv[++i]) : path.join(opt.out, '222.json');
      console.log(`${BASELINE}: ${writeBaseline(f)} steps`);
      return;
    }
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

module.exports = { runSave, seedRegs, saves, legSetups, keyed, readBaseline, writeBaseline, BASELINE, STEPS_DIR };
if (require.main === module) main();
