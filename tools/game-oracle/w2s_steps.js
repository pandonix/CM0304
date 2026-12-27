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
//   --eax-full: compare all 32 bits of eax (default: the low byte, as the
//     slot handlers return a status in al)
//   --fill-dead: fill the stack below esp with 0xcd (default: keep the original's
//     dead bytes, which are part of the step's input like memory)
//   --splice (W2-LP): an L0 step runs with the L1 handlers nobody ported taken
//     from their own records instead of stopping at them. Each slot-4/slot-5
//     handler call the L0 step makes is matched, in order, with the step's next
//     L1 record (same callee, entry esp, ecx, first two arguments and game
//     date). A matched call is checked against the record's pre state (what
//     differs counts), then the post state is loaded in its place (heap,
//     .data, allocator, counters, files; the stack only below the call's
//     return address) and the record's eax returned; a ported handler runs
//     instead and is checked against pre and post. An unmatched call of an
//     unported handler is a no-op in the original (it wrote no record): it
//     returns 0 without running. L1 records left unmatched at the end count
//     as differences. The row says how many calls were spliced (`spliced`),
//     ran (`ran`) or skipped as no-ops (`noop`). So "the L0 step's own code
//     and plumbing give 0 while its handlers are not ported yet" is
//     `ok` with spliced > 0; without --splice such a step stops at its first
//     unported handler. --splice-all splices the ported handlers too.
//   node tools/game-oracle/w2s_steps.js --write-baseline RUN_JSON
//     writes w2s-base222.tsv: the keys of the steps that are ok in RUN_JSON
//   node tools/game-oracle/w2s_steps.js --list-ports [--src DIR]
//     every port address the runner registers (one per line), for build_w2_ledger.py
//   --steps-dir DIR (W2b-REC): read the recordings from DIR/<save> instead of
//     copy/game-oracle/w2steps (W2b samples: copy/game-oracle/w2b/steps); with
//     no --save, every recording in DIR. Output and defaults are unchanged.
//     The run JSON goes to --out (default copy/game-oracle/w2s/run); use
//     --out copy/game-oracle/w2b/run for W2b samples.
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

function saves(dir = STEPS_DIR) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter(s => fs.existsSync(path.join(dir, s, 'index.json'))).sort();
}

function startCopy(st) {
  return Object.assign({}, st, {
    files: new Map([...st.files].map(([k, o]) => [k, Object.assign({}, o, { data: o.data.slice() })])),
  });
}

function diffCount(r, same, eaxBad) {
  // slack: compared side against side (game-cmp.js rule 3, W2-SLK)
  return r.blocks_only_a + r.blocks_only_b + r.size_differs + r.live_bytes + r.slack_differs
    + r.dead_bytes_differ + r.data_bytes + same.length + (eaxBad ? 1 : 0);
}

// a deep copy of a replay state (the splice look-ahead replays on it)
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

// --splice: load a record's state into the running runtime in place of a
// handler call (as game-load-whole.js loadInto, W1-N1), except the stack:
// only the bytes below the call's return address slot `sp` (the handler's
// own dead frames); the callers' frames above stay ours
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

// --splice: the addresses in [lo, hi) where our stack and a state's differ
function frameDiff(st, m, lo, hi) {
  const g = st.regions.stack;
  const out = [];
  for (let a = lo; a < hi; a++) if (m.u8(a) !== g.buf[a - g.lo]) out.push(hx(a));
  return out;
}

// --splice: wrap the L1 handlers of an L0 step (see the usage). nested: the
// step's L1 pre records in order ({n, post, callee, esp, ecx, args, date});
// la: a look-ahead replay positioned at the L0 pre record.
function installSplice(R, handlers, nested, la, quick, opts, top) {
  const sp = { k: 0, depth: 0, spliced: 0, ran: 0, noop: 0, bad: [] };
  const m = R.m;
  const date = () => [m.u16(0x00d54f9c), m.u16(0x00d54f9e), m.u8(0x00d54fa0)].join('-');
  for (const H of handlers) {
    const f = R.ports.get(H);
    R.ports.set(H, function (R2, ecx, ...a) {
      if (sp.depth > 0) {
        if (!f) throw new Error('0x' + hx(H) + ' not ported');
        return f.call(this, R2, ecx, ...a);
      }
      const s = nested[sp.k];
      const hit = s && s.callee === H && (R2.sp >>> 0) === s.esp && (ecx >>> 0) === s.ecx
        && (a[0] >>> 0) === (s.args[0] >>> 0) && (a[1] >>> 0) === (s.args[1] >>> 0) && date() === s.date;
      if (!hit) {
        // --splice-all: a call with no record changed nothing outside the stack in
        // the original (the recorder keeps only calls that do), so it is a no-op
        // like an unported one, even when a later relay ported the handler in part
        if (f && !opts.spliceAll) { sp.ran++; sp.depth++; try { return f.call(this, R2, ecx, ...a); } finally { sp.depth--; } }
        sp.noop++;
        return 0;
      }
      sp.k++;
      const pst = la.to(s.n);
      const pre = quick(pst, R2.m, R2.env);
      // the callers' live frames: from the handler's first argument up to
      // the L0 step's own arguments (the time message lives there)
      const fd = frameDiff(pst, R2.m, (R2.sp + 4) >>> 0, top);
      if (fd.length) pre.push('stack ' + fd.slice(0, 6).join(' '));
      if (pre.length) sp.bad.push(`${s.key} pre ${pre.join(',')}`);
      if (f && !opts.spliceAll) {
        sp.ran++;
        sp.depth++;
        let eax;
        try { eax = f.call(this, R2, ecx, ...a); } finally { sp.depth--; }
        const post = quick(la.to(s.post), R2.m, R2.env);
        if (post.length) sp.bad.push(`${s.key} post ${post.join(',')}`);
        return eax;
      }
      sp.spliced++;
      const st = la.to(s.post);
      spliceInto(R2, st, R2.sp);
      return st.meta.eax >>> 0;
    });
  }
  return sp;
}

// W2C-BR: calls (callee@call) after which al is not compared: the function
// gives nothing back. Its ways out leave whatever their last instructions
// used, which a port does not know, and the code behind the call overwrites al
// before it reads it, over both ways of every branch (w2cbr_eaxuse.py;
// docs/game-w2c.md, section 10). Called directly: checked behind every call in
// the exe; where the caller ends with it, that caller's calls were checked too
// (00437c90 in 00616860, 007d0b80 in 007d1f00 and 007d1fa0, 007e06b0; the one
// of 007b9b70 in 007ff060 has no direct call; of 14 such callers of 009773e0
// not all were followed up). Called through a slot other classes use too
// (0073a6d0, 0073d8b0, 0079e770, 007b51e0, 007b64d0, 007b6a90, 007bb360, 007e7a90,
// 007ed960, 00815e00): checked behind the calls listed only. Any other call
// of these functions is still compared; --eax-full compares all.
const NO_EAX = new Set(`
  00436750@0043ec18 00437c90@0043f986 0067d5e0@006a3e8e 00690190@006a0bcc 00690190@006a0d48 00699fe0@006a13cf
  0073a6d0@00730df1 0073a6d0@0073dea9 0073a6d0@0073df89 0073d8b0@0079e790 00760c50@0072ea55 0079e770@0073a6ea
  007a8f30@007afe93 007b51e0@007aa36c 00811f10@008b19b3 007b64d0@007a8fd9 007b6a90@007aa362 007b9b70@007bacda 007bb360@007ed449 007d0b80@007d2021
  007da030@007d53ef 007e06b0@0081ecce 007e2900@007ed78e 007e6550@007ed9cd 007e7a90@007ed4f6 007e82d0@0088f9e3 007e7a90@007eda60
  007e8e20@007ed695 007ed960@007e06b9 007f7a90@007d1f79 007fff90@007aa44a 008131a0@00815e68 00815e00@007b5d66 008b3760@007d1f4d
  008b9cb0@008210ab 009754e0@008b5be0 009773e0@005da1e7 009773e0@005da34a 009773e0@005da482
  008b2e40@007d5427 00811f10@008b17b1 00811f10@008b190d 007f7810@007f7c46
  0081eba0@007b5d66 007ed960@007b5d66
  006c8080@006dba53 006c85b0@006dba61 006dba50@0043e881
  006bf370@006bf85b
  00436ae0@0043e6ae
  00803290@007baca9 00804280@007baca9 0081fc80@008210fb 007bab30@007badca 008050c0@007a976c
  006a8590@0043e8e2 00406560@0043e843
  007d1fa0@007d5401
`.trim().split(/\s+/));
const rec0 = row => `${row.callee}@${row.call}`;

function runSave(save, opts = {}) {
  const SRC = opts.src || path.join(ROOT, 'src');
  const T = require(path.join(SRC, 'test', 'game-trace.js'));
  const GS = require(path.join(SRC, 'game', 'game-state.js'));
  const { compare } = require(path.join(SRC, 'game', 'game-cmp.js'));
  const reg = registrar(SRC);
  const dir = path.join(opts.stepsDir || STEPS_DIR, save);
  const idx = GS.stepIndex(dir).records;
  const files = fs.readdirSync(dir).filter(x => /^\d{4}\.cmgs$/.test(x)).sort();
  if (files.length !== idx.length) throw new Error(`${save}: ${files.length} files, ${idx.length} index records`);
  const postOf = new Map();
  idx.forEach((r, i) => { if (r.kind === 'post') postOf.set(r.pre, i); });
  // --splice: the slot-4/slot-5 handlers, each step's key (call/callee#k)
  let handlers = null, quick = null;
  const keyOf = new Map();
  if (opts.splice) {
    const H = GS.stepIndex(dir).result.handlers || {};
    handlers = [...new Set(Object.entries(H).filter(([, v]) => v[1] === 4 || v[1] === 5).map(([a]) => parseInt(a, 16))
      .concat(idx.filter(r => r.kind === 'pre' && r.level === 1).map(r => parseInt(r.callee, 16))))];
    quick = require(path.join(SRC, 'test', 'game-load-whole.js')).quick;
    const seen = {};
    idx.forEach((r, i) => {
      if (r.kind !== 'pre') return;
      const b = `${r.call}/${r.callee}`;
      seen[b] = (seen[b] || 0) + 1;
      keyOf.set(i, `${b}#${seen[b]}`);
    });
  }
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
        if (opts.splice && rec.level === 0) {
          const nested = [];
          for (let j = i + 1; j < row.post; j++) {
            const q = idx[j];
            if (q.kind !== 'pre' || q.level !== 1) continue;
            nested.push({ n: j, post: postOf.get(j), key: keyOf.get(j), callee: parseInt(q.callee, 16), esp: (q.esp - 4) >>> 0,
              ecx: q.ecx >>> 0, args: q.args, date: (q.date || []).join('-') });
          }
          let la = null;
          const look = {
            to(n) {
              if (!la) la = { st: cloneState(st), pos: i };
              if (n < la.pos) throw new Error(`splice look-ahead cannot go back (${la.pos} -> ${n})`);
              while (la.pos < n) {
                la.pos++;
                GS.applyRecord(la.st, GS.decode(new Uint8Array(fs.readFileSync(path.join(dir, files[la.pos])))));
              }
              return la.st;
            },
          };
          row.splice = installSplice(R, handlers, nested, look, quick, opts, esp);
          row.splice.total = nested.length;
        }
        if (!R.ports.has(callee)) throw new Error('0x' + rec.callee + ' not ported');
        const seed = W1S.seedRegs(meta, opts);
        if (seed) R.regs = seed;
        if (opts.plant) opts.plant(R, row);
        // W2C-REC: 009750a0's third argument is a 16-byte struct by value; the port takes its address
        const a = callee === 0x009750a0 ? [meta.args[0], meta.args[1], esp + 0xc, R.m.u32(esp + 0x1c), R.m.u32(esp + 0x20),
          R.m.u32(esp + 0x24)] : Array.from({ length: Math.max(6, R.ports.get(callee).length - 2) }, (_, i) => (i < meta.args.length ? meta.args[i] : R.m.u32(esp + 4 + 4 * i)));
        const eax = R.call(callee, meta.ecx, ...a);
        res = { R, eax };
      } catch (e) {
        const msg = String(e && e.message || e);
        res = { err: msg, stopped: /not ported/.test(msg) };
      }
      if (res.err) {
        if (row.splice) { row.spliced = row.splice.spliced; row.ran = row.splice.ran; row.noop = row.splice.noop; delete row.splice; }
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
      // eax: the low byte by default (slot handlers return a status in al);
      // --eax-full (opts.eaxFull) compares all 32 bits (W2-EAX measurement)
      const eaxMask = opts.eaxFull ? 0xffffffff : 0xff;
      const eaxBad = (opts.eaxFull || !NO_EAX.has(rec0(row))) && (((eax ?? 0) & eaxMask) >>> 0) !== ((st.meta.eax & eaxMask) >>> 0);
      row.diffs = diffCount(r, same, eaxBad);
      if (row.splice) {
        const sp = row.splice;
        row.diffs += sp.bad.length + (sp.total - sp.k);
        row.spliced = sp.spliced; row.ran = sp.ran; row.noop = sp.noop;
        if (sp.bad.length || sp.k !== sp.total) row.splice_bad = { bad: sp.bad.slice(0, 8), matched: sp.k, total: sp.total };
        delete row.splice;
      }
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

const COLS = ['save', 'n', 'post', 'level', 'func', 'call', 'callee', 'pass', 'date', 'status', 'diffs', 'ms', 'at', 'first', 'spliced'];
function tsvRow(r) {
  return COLS.map(c => c === 'first' ? (r.error || (r.first || []).slice(0, 3).join(' | ')
    || (r.splice_bad ? JSON.stringify(r.splice_bad) : ''))
    : c === 'spliced' ? (r.spliced === undefined ? '' : `${r.spliced}/${r.ran}/${r.noop}`)
      : r[c] === null || r[c] === undefined ? '' : r[c]).join('\t');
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
    else if (a === '--eax-full') opt.eaxFull = true;
    else if (a === '--splice') opt.splice = true;
    else if (a === '--splice-all') { opt.splice = true; opt.spliceAll = true; }
    else if (a === '--list-ports') list = true;
    else if (a === '--steps-dir') opt.stepsDir = path.resolve(argv[++i]);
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
  const names = opt.saves.length ? opt.saves : saves(opt.stepsDir);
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

module.exports = { runSave, listPorts, gamePorts, diffCount, saves, readBaseline, writeBaseline, BASELINE, STEPS_DIR };
if (require.main === module) main();
