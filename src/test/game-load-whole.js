#!/usr/bin/env node
// W1-N1: the whole load as our port. From the step snapshots' first record
// (the state where the driver first calls GAME:load 0043bb30), the driver's
// loop runs our 0043bb30 (game-load-body.js) with every leg's ports
// registered (tools/game-oracle/w1s_steps.js regAll, the registration its
// "other" steps use), until it returns al = 0, as w0.load does; the result
// is compared with the last record (the loaded game): .data, heap,
// allocator (live blocks, free lists in order, brk, live), the stand-ins'
// counters, open files, find handles and the file overlay, the stack from
// the entry esp up (the driver's frame), and the number of calls with
// their al.
//
// Along the way every load step 0043bb30 makes itself (the pre records
// whose function is 0043bb30) is recognised by its callee and entry esp,
// and our state is checked against the step's pre record (the code
// between steps) and post record (the step), so the first place the run
// departs from the original is named. A step whose pre or post record
// differs counts as one difference more (a difference there can be
// overwritten before the end, W1-N1's reverse check); the stack below the
// entry esp and ecx are only reported (the by-value structures pushed keep
// a few bytes the original never writes; a few callees ignore ecx).
//
// --splice KEYS (a locating aid; the test splices nothing since W1-DS2):
// the listed steps (call/callee#k, e.g. 0043c385/007b0e80#1) are not run:
// at the call our state must equal the pre record (the differences are
// reported), and the post record's whole state is loaded in their place.
// So the code between the steps is checked while those steps still differ.
//
// usage (heavy: heavy.sh; node heap <= 3000 MB):
//   node --max-old-space-size=3000 src/test/game-load-whole.js [--save 222]
//        [--splice KEY,...] [--src DIR] [--json FILE]
//   --src: load the ports from another copy of src/ (reverse checks)
// Output: a summary on stdout; --json: the full result (addresses, step
// keys and counts only; written under copy/, it is save-derived).
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const STEPS_DIR = path.join(ROOT, 'copy', 'game-oracle', 'steps');
const SENTINEL_FROM = 1;                // the record whose stack holds the driver's first call

const hx = v => (v >>> 0).toString(16).padStart(8, '0');

function parseArgs(argv) {
  const o = { save: '222', splice: [], src: path.join(ROOT, 'src'), json: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--save') o.save = argv[++i];
    else if (a === '--splice') o.splice = argv[++i].split(',').filter(Boolean);
    else if (a === '--src') o.src = path.resolve(argv[++i]);
    else if (a === '--json') o.json = path.resolve(argv[++i]);
    else throw new Error('unknown argument ' + a);
  }
  return o;
}

// the snapshots applied one record at a time
function replayer(GS, dir) {
  const files = fs.readdirSync(dir).filter(x => /^\d{3}\.cmgs$/.test(x)).sort();
  const st = GS.emptyState();
  let pos = -1;
  return {
    st,
    get pos() { return pos; },
    last: files.length - 1,
    to(n) {
      if (n < pos) throw new Error(`replay cannot go back (${pos} -> ${n})`);
      while (pos < n) {
        pos++;
        GS.applyRecord(st, GS.decode(new Uint8Array(fs.readFileSync(path.join(dir, files[pos])))));
      }
      return st;
    },
  };
}

// Which registered ports are ours (src/game) and which test-side: the
// rule of tools/game-oracle/w1n_ports.js. Must be installed before any
// registration.
function classifier(SRC, Runtime) {
  const real = new WeakSet();
  const gdir = path.join(SRC, 'game');
  for (const f of fs.readdirSync(gdir).filter(x => x.endsWith('.js')).sort()) {
    const M = require(path.join(gdir, f));
    if (M && M.PORTS) for (const fn of Object.values(M.PORTS)) if (typeof fn === 'function') real.add(fn);
  }
  const Load = require(path.join(gdir, 'game-load.js'));
  const tp = Load.textPorts;
  Load.textPorts = GT => {
    const o = tp(GT);
    for (const fn of Object.values(o)) real.add(fn);
    return o;
  };
  const read = d => fs.readdirSync(d).filter(x => x.endsWith('.js')).map(x => fs.readFileSync(path.join(d, x), 'utf8'));
  const GTXT = read(gdir).join('\n');
  const TTXT = read(path.join(SRC, 'test')).concat(read(path.join(ROOT, 'tools', 'game-oracle'))).join('\n');
  const cls = new WeakMap();
  const isOurs = f => {
    if (real.has(f)) return true;
    if (!cls.has(f)) {
      const t = Function.prototype.toString.call(f);
      cls.set(f, !t.includes('[native code]') && GTXT.includes(t) && !TTXT.includes(t));
    }
    return cls.get(f);
  };
  const rec = { on: false, ours: new Set(), test: new Set() };
  const reg = Runtime.prototype.register;
  const WRAPPED = new WeakSet();
  Runtime.prototype.register = function (table) {
    const t = {};
    for (const [a, f] of Object.entries(table)) {
      if (typeof f !== 'function' || WRAPPED.has(f)) { t[a] = f; continue; }
      const addr = Number(a), ours = isOurs(f);
      const w = function (...args) {
        if (rec.on) (ours ? rec.ours : rec.test).add(addr);
        return f.apply(this, args);
      };
      WRAPPED.add(w);
      t[a] = w;
    }
    return reg.call(this, t);
  };
  return rec;
}

// a quick equality of our memory and environment with a snapshot state:
// what differs (heap, data, allocator, counters, files); the stack apart
function quick(st, m, env) {
  const bad = [];
  const eq = (a, b) => a.length === b.length && Buffer.from(a.buffer, a.byteOffset, a.length)
    .equals(Buffer.from(b.buffer, b.byteOffset, b.length));
  const h = st.regions.heap;
  if (!eq(h.buf.subarray(0, h.len), m.heapBytes())) bad.push('heap');
  const d = st.regions.data;
  if (!eq(d.buf.subarray(0, d.len), m.data)) bad.push('data');
  if (st.brk !== m.arena.brk) bad.push('brk');
  if (st.live !== m.arena.live) bad.push('live');
  if (st.sizes.size !== m.arena.sizes.size || [...st.sizes].some(([k, v]) => m.arena.sizes.get(k) !== v)) bad.push('sizes');
  const fl = s => JSON.stringify([...s].filter(([, l]) => l.length).sort((p, q) => p[0] - q[0]));
  if (fl(st.free) !== fl(m.arena.free)) bad.push('free');
  for (const k of ['tick', 'rand', 'tm', 'nextFind']) if (st[k] !== env[k]) bad.push(k);
  const fa = [...st.files].sort((p, q) => p[0] - q[0]), fb = [...env.files].sort((p, q) => p[0] - q[0]);
  if (fa.length !== fb.length || fa.some(([k, o], i) => {
    const [k2, o2] = fb[i];
    return k !== k2 || o.path !== o2.path || o.mode !== o2.mode || o.pos !== o2.pos || !!o.writing !== !!o2.writing
      || !!o.dirty !== !!o2.dirty || !eq(o.data, o2.data);
  })) bad.push('files');
  if (JSON.stringify([...st.finds].sort()) !== JSON.stringify([...env.finds].sort())) bad.push('finds');
  const va = st.vfs, vb = env.vfs;
  if (va.overlay.size !== vb.overlay.size || [...va.overlay].some(([k, v]) => !vb.overlay.has(k) || !eq(v, vb.overlay.get(k)))
    || JSON.stringify([...va.deleted].sort()) !== JSON.stringify([...vb.deleted].sort())
    || JSON.stringify([...va.dirs].sort()) !== JSON.stringify([...vb.dirs].sort())) bad.push('vfs');
  return bad;
}

// which files and overlay entries differ (paths only)
function filesDiff(st, env) {
  const eq = (a, b) => a.length === b.length && Buffer.from(a).equals(Buffer.from(b));
  const ov = [];
  for (const k of new Set([...st.vfs.overlay.keys(), ...env.vfs.overlay.keys()])) {
    const a = st.vfs.overlay.get(k), b = env.vfs.overlay.get(k);
    if (!a || !b || !eq(a, b)) ov.push(`${k}: ${a ? a.length : '-'} / ${b ? b.length : '-'} bytes (original / ours)`);
  }
  const del = [...new Set([...st.vfs.deleted, ...env.vfs.deleted])].filter(k => st.vfs.deleted.has(k) !== env.vfs.deleted.has(k));
  const dirs = [...new Set([...st.vfs.dirs, ...env.vfs.dirs])].filter(k => st.vfs.dirs.has(k) !== env.vfs.dirs.has(k));
  const files = [];
  for (const k of new Set([...st.files.keys(), ...env.files.keys()])) {
    const a = st.files.get(k), b = env.files.get(k);
    if (!a || !b || a.path !== b.path || a.pos !== b.pos || !eq(a.data, b.data)) files.push(`${hx(k)} ${a ? a.path : '-'} / ${b ? b.path : '-'}`);
  }
  return { overlay: ov.slice(0, 12), deleted: del.slice(0, 12), dirs: dirs.slice(0, 12), files: files.slice(0, 12) };
}

// differing bytes of the stack in [lo, hi) between a state and our memory
function stackDiff(st, m, lo, hi) {
  const sg = st.regions.stack;
  let n = 0, first = null;
  for (let a = lo; a < hi; a++) {
    if (m.u8(a) !== sg.buf[a - sg.lo]) { n++; if (first === null) first = a; }
  }
  return { n, first: first === null ? null : hx(first) };
}

// load a snapshot state into a running runtime in place (a splice)
function loadInto(R, st) {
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
  for (const r of ['stack', 'teb']) {
    const g = st.regions[r];
    for (const s of m.segments) {
      const lo = Math.max(s.base, g.lo), hi = Math.min(s.base + s.bytes.length, g.lo + g.len);
      if (lo < hi && (s.base === 0x0efe0000) === (r === 'teb')) s.bytes.set(g.buf.subarray(lo - g.lo, hi - g.lo), lo - s.base);
    }
  }
  const env = R.env;
  env.tick = st.tick; env.rand = st.rand; env.tm = st.tm; env.nextFind = st.nextFind;
  env.files = new Map([...st.files].map(([k, o]) => [k, Object.assign({}, o, { data: o.data.slice() })]));
  env.finds = new Map([...st.finds].map(([k, v]) => [k, v.map(x => x.slice())]));
  env.vfs.overlay = new Map(st.vfs.overlay);
  env.vfs.deleted = new Set(st.vfs.deleted);
  env.vfs.dirs = new Set(st.vfs.dirs);
}

function run(opt) {
  const SRC = opt.src;
  const { Runtime } = require(path.join(SRC, 'game', 'game-rt.js'));
  const rec = classifier(SRC, Runtime);
  const GS = require(path.join(SRC, 'game', 'game-state.js'));
  const T = require(path.join(SRC, 'test', 'game-trace.js'));
  const { compare } = require(path.join(SRC, 'game', 'game-cmp.js'));
  const W = require(path.join(ROOT, 'tools', 'game-oracle', 'w1s_steps.js'));
  const Body = require(path.join(SRC, 'game', 'game-load-body.js'));
  const dir = path.join(STEPS_DIR, opt.save);
  const idx = GS.stepIndex(dir).records;
  const postOf = new Map();
  idx.forEach((r, i) => { if (r.kind === 'pre') postOf.set(r.pre === undefined ? i : r.pre, null); });
  idx.forEach((r, i) => { if (r.kind === 'post') postOf.set(r.pre, i); });
  // 0043bb30's own steps, in order, with their keys
  const seen = {};
  const steps = [];
  idx.forEach((r, i) => {
    if (r.kind !== 'pre') return;
    const b = r.call + '/' + r.callee;
    seen[b] = (seen[b] || 0) + 1;
    if (r.func !== '0043bb30') return;
    steps.push({ n: i, post: postOf.get(i), key: `${b}#${seen[b]}`, callee: parseInt(r.callee, 16), esp: (r.esp - 4) >>> 0,
      ecx: r.ecx >>> 0 });
  });
  for (const k of opt.splice) if (!steps.some(s => s.key === k)) throw new Error('--splice: no step ' + k + ' of 0043bb30');

  const rp = replayer(GS, dir);
  const t0 = Date.now();
  // the driver's call: entry esp, return address and arguments as the
  // first step's record holds them; GAME from the step 0043ac70's ecx
  const r1 = idx[SENTINEL_FROM];
  const B = (r1.esp + 0x14) >>> 0, E = (B + 0xf68) >>> 0;
  const s1 = rp.to(SENTINEL_FROM);
  const sk = s1.regions.stack;
  const word = a => new DataView(sk.buf.buffer, sk.buf.byteOffset).getUint32(a - sk.lo, true);
  const ret = word(E), folder = word(E + 4), name = word(E + 8), keep = word(E + 0x10);
  const game = idx.find(r => r.kind === 'pre' && r.callee === '0043ac70').ecx >>> 0;
  // start over from record 0 (the replayer only goes forward)
  const rp0 = replayer(GS, dir);
  const start = rp0.to(0);
  const before = Object.assign({}, start, {
    files: new Map([...start.files].map(([k, o]) => [k, Object.assign({}, o, { data: o.data.slice() })])),
  });
  const R = T.runtimeAt(before, E, undefined, true);
  const teb = start.regions.teb;
  if (teb && teb.len) R.m.addSegment(teb.lo, teb.buf.slice(0, teb.len));
  const { regAll } = W.legSetups(SRC);
  regAll(R);
  R.register(Body.PORTS);

  // the steps: recognised at their callee's entry with their esp
  const out = { save: opt.save, spliced: opt.splice.slice(), steps: [], passes: [], status: null };
  let k = 0, depth = 0;
  const firstBad = { pre: null, post: null };
  const check = (when, s) => {
    const st = rp.to(when === 'pre' ? s.n : s.post);
    const bad = quick(st, R.m, R.env);
    const row = { key: s.key, when, bad };
    if (opt.onCheck) opt.onCheck(when, s, R, st);    // tools (w1ds2_deep.js): look at the dead stack
    if (when === 'pre') {
      const lo = R.sp;
      row.frame = stackDiff(st, R.m, Math.max(lo, (E - 0xf68) >>> 0), E);
      row.below = stackDiff(st, R.m, lo + 4, Math.max(lo + 4, (E - 0xf68) >>> 0));
    }
    if (bad.length && !firstBad[when]) {
      const r = compare(st, R.m, { limit: 8 });
      firstBad[when] = { key: s.key, bad, live_bytes: r.live_bytes, blocks_only_a: r.blocks_only_a,
        blocks_only_b: r.blocks_only_b, data_bytes: r.data_bytes, first: r.first.slice(0, 8),
        by_label: Object.fromEntries(Object.entries(r.by_label).slice(0, 12)) };
    }
    return row;
  };
  for (const addr of new Set(steps.map(s => s.callee))) {
    const f = R.port(addr);
    R.ports.set(addr, function (R2, ...a) {
      const s = steps[k];
      if (depth > 0 || !s || s.callee !== addr || (R2.sp >>> 0) !== s.esp) return f.call(this, R2, ...a);
      k++;
      const row = { key: s.key, pre: check('pre', s) };
      // ecx is not in the snapshot comparison: checked here (a few callees
      // do not read it: the original's ecx there is a left-over)
      if ((a[0] >>> 0) !== s.ecx) row.ecx = [hx(a[0]), hx(s.ecx)];
      out.steps.push(row);
      const was = rec.on;
      rec.on = false;
      depth++;
      try {
        if (opt.splice.includes(s.key)) {
          const post = rp.to(s.post);
          loadInto(R2, post);
          row.spliced = true;
          return post.meta.eax >>> 0;
        }
        const eax = f.call(this, R2, ...a);
        row.post = check('post', s);
        return eax;
      } finally { depth--; rec.on = was; }
    });
  }

  // the driver (w0.load): call until al = 0
  R.regs = { ebx: 0, ebp: 0, esi: 0, edi: 0 };
  let first = 1, err = null;
  rec.on = true;
  try {
    for (let pass = 0; pass < 4; pass++) {
      R.sp = E;
      R.m.w32(E, ret); R.m.w32(E + 4, folder); R.m.w32(E + 8, name); R.m.w32(E + 0xc, first); R.m.w32(E + 0x10, keep);
      const eax = R.call(0x0043bb30, game, folder, name, first, keep);
      out.passes.push({ first, al: eax & 0xff });
      if ((eax & 0xff) === 0) break;
      first = 0;
    }
  } catch (e) {
    err = String(e && e.stack || e);
  }
  rec.on = false;
  out.ms = Date.now() - t0;
  out.ours_outside = [...rec.ours].sort((p, q) => p - q).map(hx);
  out.test_outside = [...rec.test].sort((p, q) => p - q).map(hx);
  out.first_bad = firstBad;
  out.steps_seen = k;
  out.steps_total = steps.length;
  if (err) {
    out.status = 'error';
    out.error = err.split('\n').slice(0, 6).join(' | ');
    return out;
  }
  // the end: the loaded game
  const end = rp.to(rp.last);
  const r = compare(end, R.m, { limit: 12 });
  const same = quick(end, R.m, R.env);
  const sg = end.regions.stack;
  const caller = stackDiff(end, R.m, E, sg.lo + sg.len);
  const origPasses = Math.max(...idx.map(x => x.pass || 0));
  const passBad = out.passes.length !== origPasses || out.passes.some((p, i) => (p.al !== 0) !== (i < origPasses - 1));
  out.end = { blocks_only_a: r.blocks_only_a, blocks_only_b: r.blocks_only_b, size_differs: r.size_differs,
    live_bytes: r.live_bytes, slack_nonzero: r.slack_nonzero, dead_bytes_differ: r.dead_bytes_differ, data_bytes: r.data_bytes,
    state: same, caller_stack: caller.n, passes: passBad ? `${out.passes.length} calls, original ${origPasses}` : null,
    first: r.first.slice(0, 12), by_label: Object.fromEntries(Object.entries(r.by_label).slice(0, 16)) };
  if (same.includes('vfs') || same.includes('files')) out.end.files = filesDiff(end, R.env);
  // the steps whose pre or post record our state did not match (the code
  // between the steps, or a step): counted too, since a difference there
  // can be overwritten before the end
  const stepBad = out.steps.filter(x => x.pre.bad.length || (x.post && x.post.bad.length)).map(x => x.key);
  out.end.steps_differing = stepBad;
  out.diffs = r.blocks_only_a + r.blocks_only_b + r.size_differs + r.live_bytes + r.slack_nonzero[0] + r.slack_nonzero[1]
    + r.dead_bytes_differ + r.data_bytes + same.length + caller.n + (passBad ? 1 : 0) + stepBad.length
    + (out.steps_seen !== out.steps_total ? 1 : 0);
  out.status = out.diffs ? 'diff' : 'ok';
  out.rss_mb = Math.round(process.memoryUsage().rss / 2 ** 20);
  return out;
}

function main() {
  const opt = parseArgs(process.argv.slice(2));
  if (!fs.existsSync(path.join(STEPS_DIR, opt.save, 'index.json'))) {
    console.log(JSON.stringify({ save: opt.save, status: 'no-data' }));
    return;
  }
  const out = run(opt);
  if (opt.json) {
    fs.mkdirSync(path.dirname(opt.json), { recursive: true });
    fs.writeFileSync(opt.json, JSON.stringify(out, null, 1));
  }
  const brief = Object.assign({}, out);
  delete brief.steps; delete brief.ours_outside; delete brief.test_outside;
  console.log(JSON.stringify(brief, null, 1));
  const bad = out.steps.filter(s => (s.pre && s.pre.bad.length) || (s.post && s.post.bad.length));
  console.log(`steps ${out.steps_seen}/${out.steps_total}; steps with differences: ${bad.length}`);
  for (const s of out.steps) {
    const f = s.pre.frame, b = s.pre.below;
    console.log(`${s.key}\tpre ${s.pre.bad.join(',') || 'ok'} frame ${f.n}${f.first ? '@' + f.first : ''} below ${b.n}`
      + `\t${s.spliced ? 'SPLICED (temporary)' : 'post ' + (s.post ? s.post.bad.join(',') || 'ok' : '-')}`
      + (s.ecx ? `\tecx ${s.ecx[0]} (original ${s.ecx[1]})` : ''));
  }
}

module.exports = { run, quick, loadInto };
if (require.main === module) main();
