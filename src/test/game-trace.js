// W1-D: replaying a call-level trace of the original (tools/game-oracle/
// w1d_trace.py) and checking ports against it.
//
// A trace is a sequence of CMGS delta records, one at each entry to and
// exit from a traced function. For a function under test, at each of its
// `in` records the port runs on a copy of the state there; at the matching
// `out` record the copy must equal the original's state:
//   .data and the heap byte for byte, the allocator (live blocks, free
//   lists in order, brk, live bytes), the stand-ins' counters, open files
//   (path, mode, position, flags, contents), find handles and the file
//   overlay; the stack above the call's own arguments (the caller's frame,
//   where a callee writes through pointers to the caller's locals);
//   the return value, in the width its callers use.
// The stack below (the callee's frame) and the thread block are not
// compared (docs/game-heap.md section 5).
//
// Copies share the open files' buffers: the stand-ins replace a buffer on
// write and never change one in place.
'use strict';
const fs = require('fs');
const zlib = require('zlib');
const GS = require('../game/game-state.js');
const GM = require('../game/game-mem.js');
const GE = require('../game/game-env.js');
const { Runtime } = require('../game/game-rt.js');

const STACK_BELOW = 0x40000;            // stack mapped below the call's esp for the port's own frames

let rdataCache = null;
function rdata() {
  if (!rdataCache) {
    rdataCache = GM.peSections(GM.readExe()).find(s => s.va === GM.RDATA_LO).bytes.slice();
    standInImports(rdataCache);
  }
  return rdataCache;
}
// The import table as the recorder had it (tools/match-oracle/machine.py: one
// 16-byte slot from 0f000000 for each import, in the file's order): registers
// that hold an import's address are saved on the stack, and what is left there
// can end up in live memory and in files.
function standInImports(b) {
  const exe = GM.readExe(), d = new DataView(exe.buffer, exe.byteOffset, exe.byteLength);
  const opt = d.getUint32(0x3c, true) + 24, base = d.getUint32(opt + 28, true);
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), at = rva => rva + base - GM.RDATA_LO;
  let slot = 0x0f000000;
  for (let q = at(d.getUint32(opt + 104, true)); v.getUint32(q + 12, true) !== 0; q += 20) {
    const names = v.getUint32(q, true) || v.getUint32(q + 16, true), iat = v.getUint32(q + 16, true);
    for (let i = 0; v.getUint32(at(names) + 4 * i, true) !== 0; i++, slot += 16) v.setUint32(at(iat) + 4 * i, slot, true);
  }
}

function* records(path) {
  const buf = fs.readFileSync(path);
  for (let o = 0; o < buf.length;) {
    const n = buf.readUInt32LE(o);
    const raw = new Uint8Array(zlib.inflateSync(buf.subarray(o + 4, o + 4 + n)));
    o += 4 + n;
    const v = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
    const hl = v.getUint32(8, true);
    const header = JSON.parse(Buffer.from(raw.subarray(12, 12 + hl)).toString('utf8'));
    yield { header, payload: raw.subarray(12 + hl) };
  }
}

// GS.applyRecord plus the trace's appended-file rows (9th field: bytes kept)
function apply(st, rec) {
  const old = st.files;
  GS.applyRecord(st, rec);
  for (const row of rec.header.files) {
    if (row.length < 9) continue;
    const [f, , , , , , po, n, keep] = row;
    const prev = old.get(f).data;
    const d = new Uint8Array(keep + n);
    d.set(prev.subarray(0, keep));
    d.set(rec.payload.subarray(po, po + n), keep);
    st.files.get(f).data = d;
  }
  return st;
}

// A runtime on a copy of state st, the port's stack pointer at esp.
function runtimeAt(st, esp, base, keepDead) {
  const heap = st.regions.heap;
  const m = new GM.GameMem({ heapBytes: heap.len + (8 << 20) });
  m.heap.bytes.set(heap.buf.subarray(0, heap.len));
  m.arena.brk = st.brk;
  m.arena.sizes = new Map(st.sizes);
  m.arena.free = new Map([...st.free].map(([k, v]) => [k, v.slice()]));
  m.arena.live = st.live;
  m.arena.peak = st.brk - GM.HEAP_BASE;
  m.mapData(st.regions.data.buf.slice(0, st.regions.data.len));
  const sg = st.regions.stack;
  const lo = Math.max(sg.lo, esp - STACK_BELOW) - sg.lo;
  const below = sg.buf.slice(lo, sg.len);
  // below esp is dead in the original: 0xcd there, so that a port reading
  // a local of its own it never wrote does not find the original's bytes
  if (!keepDead) below.fill(0xcd, 0, esp - sg.lo - lo);
  m.addSegment(sg.lo + lo, below);
  m.addSegment(GM.RDATA_LO, rdata());
  const env = new GE.GameEnv(m, new GE.VFS(base));
  env.tick = st.tick; env.rand = st.rand; env.tm = st.tm; env.nextFind = st.nextFind;
  env.files = new Map([...st.files].map(([k, o]) => [k, Object.assign({}, o)]));
  env.finds = new Map([...st.finds].map(([k, v]) => [k, v.map(x => x.slice())]));
  env.vfs.overlay = new Map(st.vfs.overlay);
  env.vfs.deleted = new Set(st.vfs.deleted);
  env.vfs.dirs = new Set(st.vfs.dirs);
  return new Runtime(m, env, esp);
}

function firstDiff(a, b) {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) if (a[i] !== b[i]) return i;
  return a.length === b.length ? -1 : n;
}
const same = (a, b) => a.length === b.length && Buffer.from(a.buffer, a.byteOffset, a.length)
  .equals(Buffer.from(b.buffer, b.byteOffset, b.length));
const hex = v => '0x' + (v >>> 0).toString(16);

// Differences between a port's runtime and the original's state st after
// a call whose arguments end at `argEnd` (stack address).
function diffState(R, st, argEnd) {
  const out = [];
  const m = R.m, env = R.env;
  const d = st.regions.data.buf.subarray(0, st.regions.data.len);
  if (!same(m.data, d)) out.push('.data ' + hex(GM.DATA_LO + firstDiff(m.data, d)));
  const h = st.regions.heap.buf.subarray(0, st.regions.heap.len);
  if (m.brk !== st.brk) out.push(`brk ${hex(m.brk)} != ${hex(st.brk)}`);
  else if (!same(m.heapBytes(), h)) out.push('heap ' + hex(GM.HEAP_BASE + firstDiff(m.heapBytes(), h)));
  const sz = m.arena.sizes;
  if (sz.size !== st.sizes.size || [...sz].some(([k, v]) => st.sizes.get(k) !== v)) out.push('live blocks');
  const fl = x => JSON.stringify([...x].filter(([, l]) => l.length).sort((p, q) => p[0] - q[0]));
  if (fl(m.arena.free) !== fl(st.free)) out.push('free lists');
  if (m.arena.live !== st.live) out.push('live bytes');
  for (const k of ['tick', 'rand', 'tm', 'nextFind']) if (env[k] !== st[k]) out.push(k);
  const fa = [...env.files].sort((p, q) => p[0] - q[0]), fb = [...st.files].sort((p, q) => p[0] - q[0]);
  if (fa.length !== fb.length || fa.some(([k, o], i) => {
    const [k2, o2] = fb[i];
    return k !== k2 || o.path !== o2.path || o.mode !== o2.mode || o.pos !== o2.pos || !!o.writing !== !!o2.writing ||
      !!o.dirty !== !!o2.dirty || !same(o.data, o2.data);
  })) out.push('files');
  if (JSON.stringify([...env.finds].sort()) !== JSON.stringify([...st.finds].sort())) out.push('finds');
  const va = env.vfs, vb = st.vfs;
  if (va.overlay.size !== vb.overlay.size || [...va.overlay].some(([k, v]) => !vb.overlay.has(k) || !same(v, vb.overlay.get(k))))
    out.push('vfs overlay');
  if (JSON.stringify([...va.deleted].sort()) !== JSON.stringify([...vb.deleted].sort())) out.push('vfs deleted');
  if (JSON.stringify([...va.dirs].sort()) !== JSON.stringify([...vb.dirs].sort())) out.push('vfs dirs');
  const sg = st.regions.stack;
  const seg = m.segments.find(s => s.base <= argEnd && argEnd < s.end && s.base >= sg.lo && s.base < sg.lo + sg.len);
  const a = seg.bytes.subarray(argEnd - seg.base), b = sg.buf.subarray(argEnd - sg.lo, sg.len);
  if (!same(a, b)) out.push('caller stack ' + hex(argEnd + firstDiff(a, b)));
  return out;
}

const MASK = { u8: 0xff, u16: 0xffff, u32: 0xffffffff };

// Check ports against every call in a trace. spec: {addr: {args(ev) ->
// [ecx, ...], argBytes, ret: 'u8'|'u16'|'u32'|null}}; register(R) adds
// the ports. only: addresses to run (default: all in spec). Returns
// {addr: {calls, ok, bad: [{rec, why}]}}. stop: return at the first
// call that differs.
function check(path, spec, register, opts = {}) {
  const only = opts.only ? new Set(opts.only) : null;
  const res = {};
  const st = GS.emptyState();
  const open = [];
  let k = 0, nIn = 0;
  for (const rec of records(path)) {
    apply(st, rec);
    const e = rec.header.meta;
    const f = parseInt(e.f, 16);
    if (e.ev === 'in') {
      const ord = nIn++;
      let job = null;
      const sp = spec[f];
      if (sp && (!only || only.has(f)) && (!opts.limit || !res[f] || res[f].calls < opts.limit)) {
        const r = res[f] || (res[f] = { calls: 0, ok: 0, bad: [] });
        r.calls++;
        // the stack words at entry (return address first), from the state
        const sg = st.regions.stack, so = e.esp - sg.lo;
        e.w = Array.from({ length: 24 }, (_, i) => (sg.buf[so + 4 * i] | sg.buf[so + 4 * i + 1] << 8 |
          sg.buf[so + 4 * i + 2] << 16 | sg.buf[so + 4 * i + 3] << 24) >>> 0);
        const R = runtimeAt(st, e.esp, opts.base, sp.keepDead);
        register(R);
        if (sp.regs) R.regs = sp.regs(e);              // registers its caller holds
        if (opts.hook) opts.hook(R);
        const log = opts.reads ? logReads(R) : null;
        let eax, err = null;
        try { eax = R.call(f, ...sp.args(e)); } catch (x) { err = x; }
        job = { R, eax, err, rec: k, ord, log };
      }
      open.push([f, job]);
    } else {
      const [g, job] = open.pop();
      if (g !== f) throw new Error(`trace out of order at ${k}: ${e.f} closes ${hex(g)}`);
      if (job) {
        const r = res[f];
        const sp = spec[f];
        let why = [];
        if (job.err) why.push(String(job.err && job.err.message || job.err));
        else {
          why = diffState(job.R, st, e.esp + 4 + sp.argBytes);
          if (sp.ret && ((job.eax ^ e.eax) & MASK[sp.ret])) why.push(`eax ${hex(job.eax)} != ${hex(e.eax)}`);
          if (job.log) {
            const extra = readsOutside(job.log, opts.reads[job.ord] || []);
            if (extra) why.push('reads ' + extra);
          }
        }
        // opts.tolerate(why, rec): a reason that is not the port's fault (a
        // callee of another leg not ported yet): counted in r.foreign
        // (tolerate gets the reason and the call's in record number)
        if (why.length && opts.tolerate && why.every(w => opts.tolerate(w, job.rec))) r.foreign = (r.foreign || 0) + 1;
        else {
          if (why.length) { if (r.bad.length < 5) r.bad.push({ rec: job.rec, why }); } else r.ok++;
          if (why.length && opts.stop) return res;
        }
      }
    }
    k++;
  }
  return res;
}

// Read check: the bytes a port reads, outside the stack and the thread
// block, and outside the stand-ins (the original's are Python, unseen by
// tools/game-oracle/w1d_readcheck.py); the CRT's string functions are the
// real msvcr71 code there, so their reads count on both sides.
const STAND_INS = ['malloc', 'free', 'realloc', 'newMem', 'atexit', 'swprintf', 'tolower', 'towlower', 'fopen', 'fclose', 'fread', 'fwrite',
  'fseek', 'fgetwc', 'fputwc', 'stat', 'mkdir', 'globalMemoryStatus',
  // W1-D2: the file-system stand-ins of the folder functions
  'remove', 'rename', 'wrmdir', 'findfirst', 'findnext', 'findclose', 'localtime', 'getModuleFileName'];
function logReads(R) {
  const m = R.m, set = new Set();
  let off = 0;
  for (const [f, n] of [['u8', 1], ['u16', 2], ['i16', 2], ['u32', 4], ['i32', 4]]) {
    const g = m[f].bind(m);
    m[f] = a => {
      if (!off) {
        a >>>= 0;
        if (!(a >= GM.STACK && a < GM.STACK + GM.STACK_SIZE) && !(a >= GM.TEB && a < GM.TEB + 0x1000)) {
          for (let i = 0; i < n; i++) set.add(a + i);
        }
      }
      return g(a);
    };
  }
  for (const f of STAND_INS) {
    const g = R[f];
    if (typeof g !== 'function') continue;
    R[f] = (...a) => { off++; try { return g.apply(R, a); } finally { off--; } };
  }
  return set;
}
// the first byte read outside the original's ranges [[lo, hi), ...]
function readsOutside(set, ranges) {
  for (const a of [...set].sort((x, y) => x - y)) {
    let lo = 0, hi = ranges.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (ranges[mid][1] <= a) lo = mid + 1; else hi = mid; }
    if (!(lo < ranges.length && ranges[lo][0] <= a)) return hex(a);
  }
  return null;
}

// The state after the last record of a trace, and the first.
function endStates(path) {
  const st = GS.emptyState();
  let first = null;
  for (const rec of records(path)) {
    apply(st, rec);
    if (!first) first = { meta: rec.header.meta };
  }
  return { st, first };
}

module.exports = { records, apply, runtimeAt, diffState, check, endStates, logReads, readsOutside };
