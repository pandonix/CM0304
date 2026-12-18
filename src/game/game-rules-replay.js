// W1-J1: checking the rule-group settings ports (game-rules-*.js) against
// a call-level trace of the original (tools/game-oracle/w1j1_trace.py).
//
// The trace has an entry and an exit record at every call of a J1
// function and at every call a J1 function makes directly to a function of
// another leg (those are not recorded inside). For a J1 call under test:
//   * the port runs on a copy of the state at the call's entry
//     (src/test/game-trace.js runtimeAt);
//   * every call it makes is matched, in order, with the recorded calls
//     directly inside the original call (address and arguments must agree);
//   * a recorded callee that is a J1 port runs as a port (its own callees
//     matched the same way); any other callee is a stand-in: its recorded
//     effect (the records between its entry and exit: memory, allocator)
//     is applied and its recorded eax returned;
//   * at the call's exit record the copy must equal the original's state
//     (game-trace.js diffState: .data, heap, allocator, counters, files,
//     the caller's stack) and the return value must agree.
// Node only (a test tool).
'use strict';
const fs = require('fs');
const zlib = require('zlib');
const T = require('../test/game-trace.js');
const GS = require('./game-state.js');
const GM = require('./game-mem.js');

const hex = v => '0x' + (v >>> 0).toString(16).padStart(8, '0');

function decode(blob) {
  const raw = new Uint8Array(zlib.inflateSync(blob));
  const v = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const hl = v.getUint32(8, true);
  const header = JSON.parse(Buffer.from(raw.subarray(12, 12 + hl)).toString('utf8'));
  return { header, payload: raw.subarray(12 + hl) };
}

// The trace's events: ev[k] = meta of record k; pair[k] = the matching
// exit (for an entry) or entry (for an exit); kids[k] = entries directly
// inside entry k, in order.
function load(path) {
  const buf = fs.readFileSync(path);
  const blobs = [];
  for (let o = 0; o < buf.length;) {
    const n = buf.readUInt32LE(o);
    blobs.push(buf.subarray(o + 4, o + 4 + n));
    o += 4 + n;
  }
  const ev = new Array(blobs.length);
  const pair = new Int32Array(blobs.length).fill(-1);
  const parent = new Int32Array(blobs.length).fill(-1);
  const kids = new Map();
  const open = [];
  const roots = [];
  for (let k = 0; k < blobs.length; k++) {
    const e = decode(blobs[k]).header.meta;
    e.addr = parseInt(e.f, 16);
    ev[k] = e;
    if (e.ev === 'in') {
      const p = open.length ? open[open.length - 1] : -1;
      parent[k] = p;
      if (p >= 0) { if (!kids.has(p)) kids.set(p, []); kids.get(p).push(k); } else roots.push(k);
      open.push(k);
    } else if (e.ev === 'out') {
      const i = open.pop();
      if (i === undefined || ev[i].addr !== e.addr) throw new Error(`trace out of order at ${k}`);
      pair[i] = k; pair[k] = i;
    }
  }
  return { path, blobs, ev, pair, parent, kids, roots, cache: new Map() };
}

// Apply record r to state st (src/test/game-trace.js's apply), with the
// tracer's shorthands: free_delta (only changed free lists, an empty one
// dropped) and vfs.same (deleted and dirs unchanged).
function applyRec(st, r) {
  const h = r.header;
  // keep the sets themselves: apply replaces them (empty when omitted)
  const free = st.free, del = st.vfs.deleted, dirs = st.vfs.dirs;
  T.apply(st, r);
  if (h.free_delta) {
    const dv = new DataView(r.payload.buffer, r.payload.byteOffset, r.payload.byteLength);
    st.free = free;
    for (const [cap, po, n] of h.free) {
      if (n) st.free.set(cap, Array.from({ length: n }, (_, q) => dv.getUint32(po + 4 * q, true)));
      else st.free.delete(cap);
    }
  }
  if (h.vfs && h.vfs.same) { st.vfs.deleted = del; st.vfs.dirs = dirs; }
  return st;
}

function rec(tr, k) {
  let r = tr.cache.get(k);
  if (!r) {
    r = decode(tr.blobs[k]);
    if (tr.cache.size > 4096) tr.cache.clear();
    tr.cache.set(k, r);
  }
  return r;
}

// Apply the original's effect between records i (exclusive) and j
// (inclusive) to runtime R: memory ranges (the stack only where R maps
// it), live blocks, free lists, brk, live bytes, counters.
// guard {lo, bytes}: the stack from `lo` up (the checked call's caller
// frame, which the check compares) as the original had it at the checked
// call's entry; there only the bytes the original changed are written. A
// replayed call's exit record holds its whole frame and arguments, up to
// 0x20 above its entry esp, which can reach into that caller frame:
// written whole, it would put back the original's bytes over a wrong
// write of the port's.
function applyEffect(tr, R, i, j, guard) {
  const m = R.m, a = m.arena;
  let last = null;
  for (let k = i + 1; k <= j; k++) {
    const { header: h, payload: p } = rec(tr, k);
    for (const [r, off, n, po] of h.ranges) {
      if (r === 'teb') continue;
      const base = r === 'heap' ? GM.HEAP_BASE : r === 'data' ? GM.DATA_LO : h.regions.stack[0];
      const at = base + off;
      if (r === 'heap') m._grow(at + n);
      if (r === 'stack') {
        // only the part R maps (a range can start below it)
        const s = m.segments.find(g => g.base < at + n && at < g.end && g.base >= GM.STACK && g.base < GM.STACK + GM.STACK_SIZE);
        if (!s) continue;
        const lo = Math.max(at, s.base), hi = Math.min(at + n, s.end);
        if (guard && hi > guard.lo) {
          const g0 = Math.max(lo, guard.lo);
          if (g0 > lo) m.write(lo, p.subarray(po + lo - at, po + g0 - at));
          for (let x = g0; x < hi; x++) {
            const v = p[po + x - at], q = x - guard.lo;
            if (q >= guard.bytes.length || guard.bytes[q] !== v) m.w8(x, v);
          }
          continue;
        }
        m.write(lo, p.subarray(po + lo - at, po + hi - at));
        continue;
      }
      m.write(at, p.subarray(po, po + n));
    }
    const s = h.sizes;
    if (s.reset) throw new Error('full record inside a call');
    const [sp, sk] = s.set;
    const dv = new DataView(p.buffer, p.byteOffset, p.byteLength);
    for (let q = 0; q < sk; q++) a.sizes.set(dv.getUint32(sp + 8 * q, true), dv.getUint32(sp + 8 * q + 4, true));
    const [dp, dk] = s.del;
    for (let q = 0; q < dk; q++) a.sizes.delete(dv.getUint32(dp + 4 * q, true));
    const lists = h.free.map(([cap, po, n]) => [cap, Array.from({ length: n }, (_, q) => dv.getUint32(po + 4 * q, true))]);
    if (!h.free_delta) a.free = new Map(lists);
    else for (const [cap, l] of lists) { if (l.length) a.free.set(cap, l); else a.free.delete(cap); }
    last = { h, dv };
  }
  if (last) {
    const { h } = last;
    a.brk = h.brk; a.live = h.live;
    if (a.brk - GM.HEAP_BASE > a.peak) a.peak = a.brk - GM.HEAP_BASE;
    m._grow(a.brk);
    const env = R.env;
    env.tick = h.tick; env.rand = h.rand; env.tm = h.tm; env.nextFind = h.next_find;
  }
}

// Words on the original's stack at an entry record (return address first)
function words(st, esp, n) {
  const sg = st.regions.stack, so = esp - sg.lo;
  return Array.from({ length: n }, (_, q) => (sg.buf[so + 4 * q] | sg.buf[so + 4 * q + 1] << 8 |
    sg.buf[so + 4 * q + 2] << 16 | sg.buf[so + 4 * q + 3] << 24) >>> 0);
}

class Mismatch extends Error {}

// Run port `addr` of `ports` ({addr: {fn, args, ret, thiscall}}) on R for
// the call recorded at entry i. The callees go through the cursor.
// opts.standIn: addresses to replay even when ported.
// The exe's export table {name: address} (GetProcAddress on the exe's own
// handle, game-rules-base.js), read from copy/CM0304-MC/cm0304.exe as the
// oracle's stand-in reads it (gamevm.py _getprocaddress).
let exportsCache = null;
function exeExports() {
  if (exportsCache) return exportsCache;
  const d = GM.readExe();
  const v = new DataView(d.buffer, d.byteOffset, d.byteLength);
  const pe = v.getUint32(0x3c, true), opt = pe + 24;
  const base = v.getUint32(opt + 28, true);
  const dirRva = v.getUint32(opt + 96, true);
  const secs = GM.peSections(d);
  const rd32 = rva => { const a = (base + rva) >>> 0; const sct = secs.find(x => a >= x.va && a < x.va + x.bytes.length); return sct.bytes[a - sct.va] | sct.bytes[a - sct.va + 1] << 8 | sct.bytes[a - sct.va + 2] << 16 | (sct.bytes[a - sct.va + 3] << 24 >>> 0); };
  const rd16 = rva => rd32(rva) & 0xffff;
  const str = rva => { let t = ''; for (let k = 0, c; (c = rd32(rva + k) & 0xff); k++) t += String.fromCharCode(c); return t; };
  const out = new Map();
  if (dirRva) {
    const n = rd32(dirRva + 0x18), funcs = rd32(dirRva + 0x1c), names = rd32(dirRva + 0x20), ords = rd32(dirRva + 0x24);
    for (let k = 0; k < n; k++) {
      const name = str(rd32(names + 4 * k) >>> 0);
      const ord = rd16(ords + 2 * k);
      out.set(name, (base + rd32(funcs + 4 * ord)) >>> 0);
    }
  }
  exportsCache = out;
  return out;
}

function runCall(tr, R, ports, i, opts = {}) {
  const e = tr.ev[i];
  if (!R.exeExports) R.exeExports = exeExports;
  const stack = [{ k: i, next: 0 }];
  const used = [];
  const standIn = opts.standIn || new Set();
  const calls = opts.calls || new Map();
  let free = 0;
  R.port = addr => (Rr, ecx, ...args) => {
    // a DLL thunk the tracer cannot see return (qsort): no record of its
    // own, its callees belong to the caller's frame
    if (ports[addr] && ports[addr].inline) {
      // the msvcr71 qsort's own frames are not laid out as the original's
      // (src/core/qsort.js): the calls it makes are not held to its esp
      if (!ports[addr].espFree) return ports[addr].fn(Rr, ecx, ...args);
      free++;
      try { return ports[addr].fn(Rr, ecx, ...args); } finally { free--; }
    }
    const top = stack[stack.length - 1];
    const ks = tr.kids.get(top.k) || [];
    const k = ks[top.next++];
    if (k === undefined) throw new Mismatch(`${hex(tr.ev[top.k].addr)}@${top.k}: extra call ${hex(addr)}`);
    const c = tr.ev[k];
    if (c.addr !== addr) throw new Mismatch(`${hex(tr.ev[top.k].addr)}@${top.k}: call ${hex(addr)}, original ${hex(c.addr)}@${k}`);
    const p = ports[addr];
    // arguments: the port's (ecx, ...args) against the recorded entry
    const spec = p || (opts.stand && opts.stand[addr]) || {};
    if ((spec.thiscall !== false) && ecx !== undefined && ecx !== null && (ecx >>> 0) !== (c.ecx >>> 0))
      throw new Mismatch(`${hex(addr)}@${k}: ecx ${hex(ecx)} != ${hex(c.ecx)}`);
    for (let q = 0; q < Math.min(args.length, 7); q++) {
      if (args[q] === undefined) continue;
      const want = c.w[1 + q] >>> 0, got = args[q] >>> 0;
      const mask = spec.argMask ? spec.argMask[q] : 0xffffffff;
      if (((want ^ got) & mask) !== 0) throw new Mismatch(`${hex(addr)}@${k}: arg ${q} ${hex(got)} != ${hex(want)}`);
    }
    // the callee is entered at the original's esp (the ports place their
    // frames where the original does); opts.noEsp leaves this out
    if (!opts.noEsp && !free && (Rr.sp >>> 0) !== (c.esp >>> 0)) {
      if (!opts.espLog) throw new Mismatch(`${hex(addr)}@${k}: esp ${hex(Rr.sp)} != ${hex(c.esp)}`);
      opts.espLog.push([tr.ev[top.k].addr, addr, (Rr.sp - c.esp) | 0, k]);
    }
    calls.set(addr, (calls.get(addr) || 0) + 1);
    const ported = !!(p && !standIn.has(addr));
    // opts.on: {call(k, addr, R, ported), ret(k, addr, R, ported)} at
    // each matched call's entry (arguments pushed, R.sp the entry esp)
    // and return (tools/game-oracle/w1j1_frame.js)
    if (opts.on) opts.on.call(k, addr, Rr, ported);
    if (ported) {
      stack.push({ k, next: 0 });
      const r = p.fn(Rr, ecx, ...args);
      const fr = stack.pop();
      const left = (tr.kids.get(k) || []).length - fr.next;
      if (left) throw new Mismatch(`${hex(addr)}@${k}: ${left} original calls not made, next ${hex(tr.ev[tr.kids.get(k)[fr.next]].addr)}`);
      used.push(k);
      if (opts.on) opts.on.ret(k, addr, Rr, true);
      return r;
    }
    applyEffect(tr, Rr, k, tr.pair[k], opts.guard);
    Rr.edx = tr.ev[tr.pair[k]].edx;
    if (opts.on) opts.on.ret(k, addr, Rr, false);
    return tr.ev[tr.pair[k]].eax >>> 0;
  };
  const p = ports[e.addr];
  const args = opts.args;
  if (opts.on) opts.on.call(i, e.addr, R, true);
  const r = p.fn(R, e.ecx, ...args);
  const left = (tr.kids.get(i) || []).length - stack[0].next;
  if (left) throw new Mismatch(`${hex(e.addr)}@${i}: ${left} original calls not made, next ${hex(tr.ev[tr.kids.get(i)[stack[0].next]].addr)}`);
  if (opts.on) opts.on.ret(i, e.addr, R, true);
  return r;
}

const MASK = { u8: 0xff, u16: 0xffff, u32: 0xffffffff };

// Select which calls of each function to check: all when few, else the
// first 4, powers of two and the last (opts.all: every call).
function selectCalls(tr, ports, opts = {}) {
  const by = new Map();
  for (let k = 0; k < tr.ev.length; k++) {
    const e = tr.ev[k];
    if (e.ev !== 'in' || !ports[e.addr]) continue;
    if (opts.only && !opts.only.has(e.addr)) continue;
    if (opts.skip && opts.skip.has(e.addr)) continue;
    if (!by.has(e.addr)) by.set(e.addr, []);
    by.get(e.addr).push(k);
  }
  const sel = [];
  for (const [, ks] of by) {
    if (opts.all || ks.length <= 16) { sel.push(...ks); continue; }
    ks.forEach((k, n) => { if (n < 4 || ((n + 1) & n) === 0 || n === ks.length - 1) sel.push(k); });
  }
  return { sel: sel.sort((a, b) => a - b), by };
}

// Check ports against the trace. Returns {addr: {calls, checked, ok, bad}}.
// opts.sel: the entry records to check (default selectCalls); opts.state
// and opts.from: start from this state, the one before record `from`
// (tools/game-oracle/w1j1_fast.js keeps such states); the run stops once
// the last selected call has returned.
function check(tr, ports, opts = {}) {
  let sel, by;
  if (opts.sel) {
    sel = [...opts.sel].sort((a, b) => a - b);
    by = new Map();
    for (const k of sel) { const a = tr.ev[k].addr; if (!by.has(a)) by.set(a, []); by.get(a).push(k); }
  } else ({ sel, by } = selectCalls(tr, ports, opts));
  const res = {};
  for (const [a, ks] of by) res[a] = { calls: ks.length, checked: 0, ok: 0, bad: [] };
  const want = new Set(sel);
  const pending = new Map();       // exit record -> job
  const st = opts.state || GS.emptyState();
  const last = sel.length ? sel[sel.length - 1] : -1;
  for (let k = opts.from || 0; k < tr.blobs.length; k++) {
    if (k > last && !pending.size) break;
    applyRec(st, rec(tr, k));
    const e = tr.ev[k];
    if (e.ev === 'in' && want.has(k)) {
      const p = ports[e.addr];
      const w = words(st, e.esp, 1 + p.args);
      // the stack below the entry esp holds the original's leftovers, not
      // the 0xcd fill: several originals here read stack bytes they never
      // wrote (and copy them on), directly or in a callee; opts.fill keeps
      // the fill. The TEB is mapped too (fs:[0], the SEH chain).
      const R = T.runtimeAt(st, e.esp, opts.base, !opts.fill);
      const teb = st.regions.teb;
      if (teb && teb.len) R.m.addSegment(teb.lo, teb.buf.slice(0, teb.len));
      if (opts.register) opts.register(R);
      const log = opts.reads ? T.logReads(R) : null;
      let eax, err = null;
      try {
        const argEnd = e.esp + 4 + 4 * (p.stackArgs !== undefined ? p.stackArgs : p.args);
        const sg = st.regions.stack;
        const guard = opts.noGuard ? null : { lo: argEnd, bytes: sg.buf.slice(argEnd - sg.lo, sg.len) };
        eax = runCall(tr, R, ports, k, { args: w.slice(1), standIn: opts.standIn, stand: opts.stand, guard, noEsp: opts.noEsp, espLog: opts.espLog, on: opts.on });
      } catch (x) { err = x; }
      // stop: a call that already failed need not be replayed to its exit
      if (err && opts.stop) {
        const r = res[e.addr];
        r.checked++;
        r.bad.push({ rec: k, why: [err instanceof Mismatch ? err.message : String(err && err.stack || err)] });
        return res;
      }
      pending.set(tr.pair[k], { k, R, eax, err, log, argEnd: e.esp + 4 + 4 * (p.stackArgs !== undefined ? p.stackArgs : p.args) });
    } else if (e.ev === 'out' && pending.has(k)) {
      const job = pending.get(k);
      pending.delete(k);
      const f = tr.ev[job.k].addr;
      const r = res[f];
      r.checked++;
      let why = [];
      if (job.err) why.push(job.err instanceof Mismatch ? job.err.message : String(job.err && job.err.stack || job.err));
      else {
        why = T.diffState(job.R, st, job.argEnd);
        const ret = ports[f].ret;
        if (ret && ((job.eax ^ e.eax) & MASK[ret])) why.push(`eax ${hex(job.eax)} != ${hex(e.eax)}`);
        if (job.log && opts.reads) {
          const extra = T.readsOutside(job.log, opts.reads[job.k] || []);
          if (extra) why.push('reads ' + extra);
        }
      }
      if (why.length) { if (r.bad.length < 5) r.bad.push({ rec: job.k, why }); } else r.ok++;
      if (why.length && opts.stop) return res;
    }
  }
  return res;
}

module.exports = { applyRec, load, decode, rec, applyEffect, runCall, check, selectCalls, words, Mismatch };
