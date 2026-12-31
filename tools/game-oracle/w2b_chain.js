#!/usr/bin/env node
// W2b-REC3: our ports running whole days by themselves. w2s_steps.js runs
// each step from the ORIGINAL's state before it; here the state is loaded
// once (record 0 of a recording made by w2a_steps.py, --l0-only is enough)
// and then our main loop makes pass after pass on its own results, as the
// game does. After every pass the whole machine is compared with the
// recording's state at the end of that pass (game-cmp.js rules + sameState,
// as w2s_steps.js; the stack is reported, not counted: dead bytes below the
// loop's frame are the next pass's uninitialised locals).
//
// A pass that stops at a function nobody ported, or differs, is reported;
// the original's state after it is then loaded and the chain goes on
// (--stop: end there).
//
// usage (heavy: heavy.sh):
//   node tools/game-oracle/w2b_chain.js --save NAME[-TAG] [--steps-dir DIR] [--src DIR] [--out DIR]
//        [--passes N] [--stop] [--plant PASS]
//   --first N: start with pass N (from the original's state before it); --passes N: end with pass N
//   A step the recorder marked `outside` (w2c_watch.py) is not a pass: the recorded call
//     itself is made, with its arguments, `count` times, after its `pokes` (words the recorder
//     wrote: input from outside) are written.
//   --orig-stack: before each recorded handler call of a pass, put the original's
//     stack in (diagnosis: a difference that goes away comes from dead stack bytes)
//   --watch PASS:ADDR,...: during that pass list who writes these addresses (chain of
//     port addresses, value, source of a copy)
//   --keep-pad: put our own padding back after the second comparison, so that a later
//     pass that reads or copies it shows; the histories known so far stay left out while
//     they are in the original's pool (a pass without a full match: `ok`, with `pad_kept`)
//   --plant PASS: flip one heap byte of ours after that pass (reverse control: must be reported)
//   --plant PASS:hist+HEX: flip the byte at that offset of a position history a match of the pass used
//
// Position histories. A match played in full copies what its stack held into
// the padding of the 0x1c-byte records of a person's history (+9..+0xb,
// +0x12, +0x13: the rule of src/io/shadow-run.js; nothing reads them), and
// src/core has no stack. Such a pass is compared strictly first; then those
// bytes alone are taken from the original and everything is compared again.
// Nothing else differs: the status is `ok-pad` with their number (`pad`),
// counted apart from `ok`; anything else: `diff`, with the bytes outside the
// rule. The bases come from the match itself, at the entry and the return of
// 008e3100, before its people are freed: person +0x14, for the people
// shadow-run.js lists for that function; the history blocks stay (in the pool
// at 00eecadc), and a base that is not in the original's pool then is not used.
'use strict';
const fs = require('fs');
const path = require('path');
const W1S = require('./w1s_steps.js');
const W2S = require('./w2s_steps.js');

const ROOT = path.join(__dirname, '..', '..');
const PROCESS_LIST = 0x00eee4fc, KERNEL_DELIVER = 0x009984b0;
const STUBS = new Set([0x00401870]);
const UI = new Set([1, 2]);               // screen server, screen client manager
const DAY = 0x00d54f9c, YEAR = 0x00d54f9e, PERIOD = 0x00d54fa0;

// every differing heap byte: address, block + offset (live) or 'free', both values
function heapDiffs(a, b) {
  const x = a.regions.heap, y = b.regions.heap, n = Math.min(x.len, y.len), at = [];
  for (let i = 0; i < n && at.length < 200; i++) if (x.buf[i] !== y.buf[i]) at.push(i);
  const keys = [...a.sizes.keys()].sort((p, q) => p - q);
  const heap = at.map(o => {
    const p = o + x.lo;
    let lo = 0, hi = keys.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (keys[m] <= p) lo = m + 1; else hi = m; }
    const k = keys[lo - 1], z = a.sizes.get(k);
    const cls = p < k + z ? 'live' : 'free';
    return `${p.toString(16)} ${cls} ${cls === 'live' ? `${k.toString(16)}+${(p - k).toString(16)}/${z.toString(16)}` : ''} ${x.buf[o].toString(16)}!=${y.buf[o].toString(16)}`;
  });
  return { heap, heap_live: heap.filter(t => / live /.test(t)).length, heap_free: heap.filter(t => / free /.test(t)).length };
}

const SIMULATE = 0x008e3100, HISTORY_POOL = 0x00eecadc, HISTORY = 0x10680, RECORD = 0x1c;
const PAD = new Set([9, 0xa, 0xb, 0x12, 0x13]);

// the histories of everybody in the match at mt (src/io/shadow-run.js, MATCH_ALL_PADDED_FNS)
function histories(m, mt, into) {
  const people = [0x70, 0x74, 0x78, 0x80, 0x84].map(o => m.u32(mt + o));
  for (const o of [0x88, 0x8c]) {
    const t = m.u32(mt + o);
    if (!t) continue;
    for (const [list, n] of [[0x4cc, m.u8(t + 0x528)], [0x534, Math.min(m.u32(t + 0x568), 64)], [0x44c, m.u8(t + 0x564)]]) {
      if (n < 0x80) for (let j = 0; j < n; j++) people.push(m.u32(t + list + 4 * j));
    }
    people.push(m.u32(t + 0x448));
  }
  for (const q of people) if (q) { const h = m.u32(q + 0x14); if (h) into.add(h); }
}

// the bases that are entries of the original's pool (T_DEL_STEP_ARRAY: +4 data, +8 count i16)
function pooled(st, bases) {
  const at = a => { for (const g of Object.values(st.regions)) if (a >= g.lo && a + 4 <= g.lo + g.len) return new DataView(g.buf.buffer, g.buf.byteOffset + a - g.lo, 4).getUint32(0, true); return 0; };
  const pool = new Set(), data = at(HISTORY_POOL + 4), n = at(HISTORY_POOL + 8) & 0xffff;
  for (let i = 0; i < n; i++) pool.add(at(data + 4 * i));
  return [...bases].filter(b => pool.has(b)).sort((a, b) => a - b);
}

const stackSegs = (m, g) => m.segments.filter(x => x.base >= g.lo && x.base + x.bytes.length <= g.lo + g.len);

// --watch: for every byte written in the pass, which port wrote it and from
// where (a copy's source; else the newest of the last reads that holds the
// same byte: a guess). trail(addr) follows one byte back to where it is
// older than the pass: a stack address there is a dead byte nobody wrote.
function watch(R) {
  const m = R.m, st = [], by = new Map(), reads = [];
  for (const [a, f] of [...R.ports]) {
    R.ports.set(a, function (...x) {
      st.push(a);
      try { return f.apply(this, x); } finally { st.pop(); }
    });
  }
  const hx = v => (v >>> 0).toString(16).padStart(8, '0');
  let quiet = 0, seq = 0;
  const ru8 = m.u8;
  const put = (a, n, src, how) => {
    const chain = st.slice(-5).map(hx).join('>');
    seq++;
    const v = [];
    for (let i = 0; i < n; i++) v.push(by.get((src === undefined ? 0 : src + i) >>> 0));
    for (let i = 0; i < n; i++) {
      const at = (a + i) >>> 0, val = ru8.call(m, at);
      let from = src === undefined ? null : (src + i) >>> 0, prev = src === undefined ? null : v[i];
      if (src === undefined && how !== 'fill') {
        for (let k = reads.length - 1; k >= 0 && from === null; k--) {
          const [ra, rn, rb] = reads[k];
          for (let j = 0; j < rn; j++) if (rb[j] === val && (n === 1 || rn === 1 || j === i % rn)) { from = ra + j; prev = by.get(from); break; }
        }
      }
      by.set(at, { chain, how, val, from, prev, sp: R.sp, seq });
    }
  };
  for (const [k, n] of [['w8', 1], ['w16', 2], ['w32', 4]]) {
    const o = m[k];
    m[k] = function (a, v) { o.call(this, a, v); if (!quiet) put(a, n, undefined, k); };
  }
  for (const [k, n] of [['u8', 1], ['i8', 1], ['u16', 2], ['i16', 2], ['u32', 4], ['i32', 4]]) {
    const o = m[k];
    m[k] = function (a) {
      if (!quiet) {
        quiet++;
        const b = [];
        try { for (let i = 0; i < n; i++) b.push(ru8.call(this, (a + i) >>> 0)); } catch (e) { b.length = 0; } finally { quiet--; }
        reads.push([a >>> 0, b.length, b]);
        if (reads.length > 24) reads.shift();
      }
      return o.call(this, a);
    };
  }
  const cp = m.copy, fi = m.fill;
  m.copy = function (d, src, n) { quiet++; try { cp.call(this, d, src, n); } finally { quiet--; } if (!quiet) put(d, n, src, 'copy'); };
  m.fill = function (d, n, v) { quiet++; try { fi.call(this, d, n, v); } finally { quiet--; } if (!quiet) put(d, n, undefined, 'fill'); };
  return at => {
    const out = [];
    let e = by.get(at), a = at;
    for (let k = 0; k < 12; k++) {
      if (!e) { out.push(`${hx(a)}: ${k ? 'not written in this pass before' : 'not written in this pass'}`); break; }
      out.push(`${hx(a)}=${e.val.toString(16)} ${e.how} in ${e.chain} (sp ${hx(e.sp)})`);
      if (e.from === null) break;
      a = e.from; e = e.prev;
    }
    return out.join('\n      <- ');
  };
}

function run(save, opt = {}) {
  const SRC = opt.src || path.join(ROOT, 'src');
  const T = require(path.join(SRC, 'test', 'game-trace.js'));
  const GS = require(path.join(SRC, 'game', 'game-state.js'));
  const { compare } = require(path.join(SRC, 'game', 'game-cmp.js'));
  const { regAll } = W1S.legSetups(SRC);
  const extra = W2S.gamePorts(SRC);
  const dir = path.join(opt.stepsDir || W2S.STEPS_DIR, save);
  const idx = GS.stepIndex(dir).records;
  const quiet = GS.stepIndex(dir).result.quiet || [];            // calls from outside that changed nothing
  const files = fs.readdirSync(dir).filter(x => /^\d{4,}\.cmgs$/.test(x)).sort((a, b) => parseInt(a, 10) - parseInt(b, 10));
  const st = GS.emptyState();
  const apply = i => GS.applyRecord(st, GS.decode(new Uint8Array(fs.readFileSync(path.join(dir, files[i])))));
  let i = 0;
  apply(0);
  const top = ((idx.find(r => r.kind === 'pre' && r.level === 0 && !r.outside) || idx.find(r => r.kind === 'pre')).esp - 4) >>> 0;     // the return address slot, as in w2s_steps.js
  const passes = Math.max(...idx.map(r => r.pass));
  let R, procs, base;
  const hist = new Set();                 // the histories of the pass's full matches
  const known = new Set();                // --keep-pad: those of the earlier passes
  const load = () => {
    known.clear();
    base = GS.stateOf ? st : null;
    const c = Object.assign({}, st, { files: new Map([...st.files].map(([k, o]) => [k, Object.assign({}, o, { data: o.data.slice() })])) });
    R = T.runtimeAt(c, top, undefined, true);
    const teb = st.regions.teb;
    if (teb && teb.len) R.m.addSegment(teb.lo, teb.buf.slice(0, teb.len));
    regAll(R);
    for (const [a, f] of Object.entries(extra)) if (!R.ports.has(Number(a))) R.ports.set(Number(a), f);
    const sim = R.ports.get(SIMULATE);
    if (sim) R.ports.set(SIMULATE, function (R_, mt, ...x) {
      histories(R_.m, mt >>> 0, hist);
      try { return sim.call(this, R_, mt, ...x); } finally { histories(R_.m, mt >>> 0, hist); }
    });
    const sp = R.sp;
    const pl = R.m.u32(PROCESS_LIST), n = R.m.u32(pl + 8);
    procs = [];
    for (let k = 0; k < n; k++) {
      const p = R.m.u32(R.m.u32(pl + 4) + 4 * k);
      if (!p || UI.has(k)) continue;
      const f = k ? R.m.u32(R.m.u32(p) + 0xc) : KERNEL_DELIVER;
      if (!STUBS.has(f)) procs.push([k, f, k ? p : (p - 0x1c) >>> 0]);
    }
    R.sp = sp;
  };
  const p0 = opt.first || 1;
  while (i + 1 < files.length && idx[i + 1].pass < p0) apply(++i);
  load();
  for (const r of idx) {                  // the loop's calls are the recorded ones
    if (r.kind === 'pre' && r.level === 0 && !r.outside && !procs.some(([, f, p]) => f === parseInt(r.callee, 16) && p === r.ecx >>> 0)) {
      throw new Error(`the process list has no ${r.callee} at ${r.ecx}`);
    }
  }
  const pressed = new Set((GS.stepIndex(dir).result.pressed_again || []).map(x => x[0]));
  const rows = [];
  let chain = 0, longest = 0;
  const t0 = Date.now();
  for (let pass = p0; pass <= Math.min(passes, opt.passes || passes); pass++) {
    const t = Date.now();
    const row = { pass, date: [R.m.u16(DAY), R.m.u16(YEAR), R.m.u8(PERIOD)].join('-'), status: null };
    // `continue` pressed between two passes by the recorder (--again): input from
    // outside, so what it changed is written into our state
    if (pressed.has(pass - 1) && i + 1 < files.length && idx[i + 1].kind === 'pre' && idx[i + 1].pass === pass) {
      const was = ['data', 'heap'].map(n => [n, st.regions[n].buf.slice(0, st.regions[n].len)]);
      apply(++i);
      row.pressed = 0;
      for (const [n, b] of was) {
        const g = st.regions[n];
        for (let k = 0; k < g.len; k++) if (b[k] !== g.buf[k]) { R.m.w8(g.lo + k, g.buf[k]); row.pressed++; }
      }
      // the press may also have taken and given back memory
      const { arena } = R.m;
      arena.brk = st.brk; arena.live = st.live;
      arena.sizes = new Map(st.sizes);
      arena.free = new Map([...st.free].map(([k, v]) => [k, v.slice()]));
    }
    let err = null;
    const own = [];                       // our padding bytes, before the original's are set
    hist.clear();
    const trail = opt.watch && opt.watch.pass === pass ? watch(R) : null;
    // calls from outside the loop (w2c_watch.py): this step is `count` of them
    const out = idx.find(q => q.outside && q.pass === pass && q.kind === 'pre') || quiet.find(q => q.pass === pass);
    if (out) row.outside = out.callee;
    try {
      for (const [a, v] of (out && out.pokes) || []) R.m.w32(a, v);
      if (opt.origStack && out && out.kind === 'pre') {
        while (idx[i + 1] && idx[i + 1].pass === pass && idx[i + 1].kind === 'pre') apply(++i);
        const g = st.regions.stack;
        for (const x of stackSegs(R.m, g)) x.bytes.set(g.buf.subarray(x.base - g.lo, x.base - g.lo + x.bytes.length));
      }
      for (let n = 0; out && n < out.count; n++) {
        const sp = R.sp;
        R.sp = (out.esp - 4) >>> 0;
        out.args.forEach((v, k) => R.m.w32(out.esp + 4 * k, v));
        R.regs = W1S.seedRegs({ regs: { ebx: 0, esi: 0, edi: 0, ebp: 0 } }, {}) || R.regs;
        try { R.call(parseInt(out.callee, 16), out.ecx >>> 0, ...out.args); } finally { R.sp = sp; }
      }
      for (const [, f, p] of out ? [] : procs) {
        if (opt.origStack) {
          const j = idx.findIndex((q, k) => k > i && q.pass === pass && q.kind === 'pre' && parseInt(q.callee, 16) === f && q.ecx >>> 0 === p);
          if (j >= 0) {
            while (i < j) apply(++i);
            const g = st.regions.stack;
            for (const x of stackSegs(R.m, g)) x.bytes.set(g.buf.subarray(x.base - g.lo, x.base - g.lo + x.bytes.length));
          }
        }
        R.regs = W1S.seedRegs({ regs: { ebx: 0, esi: 0, edi: 0, ebp: 0 } }, {}) || R.regs;
        const s = R.call(f, p, 0, 0, 0, 0, 0, 0) | 0;
        if (f !== KERNEL_DELIVER && s > 0 && s < 3) break;
      }
    } catch (e) { err = String(e && e.message || e); if (process.env.CHAIN_STACK) console.error(pass, e && e.stack); }
    row.ms = Date.now() - t;
    if (process.env.CHAIN_TEXT && out && out.args.length > 1) {   // w2c_texts.py: our words, to lay beside its texts.txt
      const nd = R.m.u32((out.args[1] + 4) >>> 0), at = R.m.u32((nd + 8) >>> 0);
      row.text = Array.from({ length: R.m.u16((nd + 4) >>> 0) }, (_, k) => String.fromCharCode(R.m.u16((at + 2 * k) >>> 0))).join('');
    }
    if (trail) row.writes = opt.watch.at.map(trail);
    if (opt.plant === pass && !err && opt.plantAt !== undefined) {
      const at = Math.min(...hist) + opt.plantAt;      // no history: an error
      R.m.w8(at, R.m.u8(at) ^ 0x20);
    } else if (opt.plant === pass && !err) R.m.w8(R.m.arena.brk - 0x100000, R.m.u8(R.m.arena.brk - 0x100000) ^ 0x20);
    while (i + 1 < files.length && idx[i + 1].pass <= pass) apply(++i);
    if (err) {
      const m = /0x([0-9a-f]{8}) not ported/.exec(err);
      row.status = m ? 'stopped' : 'error';
      row.error = err.slice(0, 200);
      if (m) row.at = m[1];
    } else {
      let got, r, same;
      const strict = () => {
        got = GS.stateOf(R.m, R.env, base);
        r = compare(st, got, { limit: 8 });
        same = GS.sameState(st, got).filter(x => x !== 'mem.stack' && x !== 'mem.teb');
        return W2S.diffCount(r, same, false);
      };
      row.diffs = strict();
      if (same.includes('vfs')) {                 // which files: the original's, ours
        const [x, y] = [st.vfs, got.vfs], say = (n, b) => `${n} ${b.length}`;
        row.files = { theirs: [...x.overlay].filter(([n, b]) => !y.overlay.has(n) || Buffer.compare(Buffer.from(b), Buffer.from(y.overlay.get(n)))).map(q => say(...q)),
          ours: [...y.overlay].filter(([n, b]) => !x.overlay.has(n) || Buffer.compare(Buffer.from(b), Buffer.from(x.overlay.get(n)))).map(q => say(...q)),
          deleted: [[...x.deleted].filter(n => !y.deleted.has(n)), [...y.deleted].filter(n => !x.deleted.has(n))] };
      }
      if (opt.keepPad) {
        for (const b of hist) known.add(b);
        const live = new Set(pooled(st, known));
        for (const b of [...known]) if (!live.has(b)) known.delete(b);
      }
      const left = opt.keepPad ? known : hist;
      if (row.diffs && left.size) {
        const o = st.regions.heap;
        row.pad = 0;
        for (const b of pooled(st, left)) {
          for (let d = 0; d < HISTORY; d++) {
            if (PAD.has(d % RECORD) && R.m.u8(b + d) !== o.buf[b + d - o.lo]) { own.push([b + d, R.m.u8(b + d)]); R.m.w8(b + d, o.buf[b + d - o.lo]); row.pad++; }
          }
        }
        if (row.pad) { row.strict_diffs = row.diffs; row.diffs = strict(); }
        if (!hist.size) { row.pad_kept = row.pad; row.pad = 0; }
      }
      row.stack_differs = 0;
      for (const x of stackSegs(R.m, st.regions.stack)) {
        const o = st.regions.stack.buf.subarray(x.base - st.regions.stack.lo);
        for (let k = 0; k < x.bytes.length; k++) if (x.bytes[k] !== o[k]) row.stack_differs++;
      }
      row.status = row.diffs ? 'diff' : row.pad ? 'ok-pad' : 'ok';
      if (row.diffs) {
        row.same = same;
        row.first = r.first.slice(0, 5);
        Object.assign(row, heapDiffs(st, got));
      }
    }
    if (opt.keepPad) for (const [a, v] of err ? [] : own) R.m.w8(a, v);
    row.compare_ms = Date.now() - t - row.ms;
    rows.push(row);
    if (row.status === 'ok' || row.status === 'ok-pad') { chain++; longest = Math.max(longest, chain); } else {
      if (opt.stop) break;
      chain = 0;
      load();
    }
  }
  const by = {};
  for (const r of rows) by[r.status] = (by[r.status] || 0) + 1;
  return { save, passes, seconds: Math.round((Date.now() - t0) / 100) / 10, by, longest, rows,
    port_ms: rows.reduce((a, r) => a + r.ms, 0) };
}

function main() {
  const a = process.argv.slice(2), opt = { saves: [], out: path.join(ROOT, 'copy', 'game-oracle', 'w2b', 'chain') };
  for (let i = 0; i < a.length; i++) {
    if (a[i] === '--save') opt.saves.push(a[++i]);
    else if (a[i] === '--steps-dir') opt.stepsDir = path.resolve(a[++i]);
    else if (a[i] === '--src') opt.src = path.resolve(a[++i]);
    else if (a[i] === '--out') opt.out = path.resolve(a[++i]);
    else if (a[i] === '--passes') opt.passes = Number(a[++i]);
    else if (a[i] === '--keep-pad') opt.keepPad = true;
    else if (a[i] === '--plant') {
      const [p, h] = a[++i].split(':hist+');
      opt.plant = Number(p);
      if (h !== undefined) opt.plantAt = parseInt(h, 16);
    }
    else if (a[i] === '--first') opt.first = Number(a[++i]);
    else if (a[i] === '--orig-stack') opt.origStack = true;
    else if (a[i] === '--watch') {
      const [p, l] = a[++i].split(':');
      opt.watch = { pass: Number(p), at: l.split(',').map(x => parseInt(x, 16)) };
    } else if (a[i] === '--stop') opt.stop = true;
    else throw new Error('unknown argument ' + a[i]);
  }
  fs.mkdirSync(opt.out, { recursive: true });
  for (const s of opt.saves) {
    const r = run(s, opt);
    for (const x of r.rows) for (const w of x.writes || []) console.log(`${s} pass ${x.pass}: ${w}`);
    fs.writeFileSync(path.join(opt.out, s + '.json'), JSON.stringify(r, null, 1));
    for (const x of r.rows) if (x.status !== 'ok') console.log([s, x.pass, x.date, x.status, x.at || '', x.diffs || (x.status === 'ok-pad' ? x.pad + ' padding bytes of position histories left out' : ''), x.error || (x.first || []).slice(0, 2).join(' | ') + ' ' + (x.same || '')].join('\t'));
    const pad = r.rows.filter(x => x.status === 'ok-pad');
    console.log(`# ${s}: ${r.rows.length} passes ${JSON.stringify(r.by)}, ${pad.length ? `ok-pad: ${pad.reduce((a, x) => a + x.pad, 0)} padding bytes of position histories left out in ${pad.length} passes, ` : ''}longest chain ${r.longest}, dead stack bytes that differ after a pass: at most ${Math.max(0, ...r.rows.map(x => x.stack_differs || 0))}, `
      + `${r.seconds}s (our code ${(r.port_ms / 1000).toFixed(1)}s)`);
  }
}
module.exports = { run, watch, heapDiffs };
if (require.main === module) main();
