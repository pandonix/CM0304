// W1-C test harness (node only): replays the records of
// tools/game-oracle/w1c_trace.py (copy/game-oracle/w1c/<save>/) and runs
// the JS port of each recorded text call on the whole-game memory.
//
// The records are the original's machine around each kept top-level text
// call: "pre" at entry, "post" at return, and "dpre"/"dpost" around each
// stream call (W1-D's functions) the call makes. One GameMem follows the
// original: every record is written into it; at a "pre" the port runs on
// it with every write logged (the old bytes kept), and at the "post" the
// port's bytes are compared with the original's:
//   * every byte the original changed (the records' ranges inside the call)
//     and every byte the port wrote must end as the original's (the record's
//     byte, or the old byte where no record covers it);
//   * the stack below the entry esp (the callee's own frame) and the thread
//     block (SEH links, restored on return) are not compared;
//   * the return value (u32, or al only) as in game-text.js RET;
//   * the allocator: live blocks, free lists in order, brk, live bytes.
// Then the memory is set to the original's post state again, so one wrong
// port does not spoil the next call. The stream calls are stood in by the
// original's own record: the call's arguments are checked, its changes
// written (only memory; it must not allocate) and its al returned. W1-D2:
// the stream calls run W1-D's ports first and are checked against that
// record; replayed from the record only where the port cannot run here (a
// buffer refill needs the file; a targeted case's stream is not in its
// record). opts.recordedStreams: the record only, as before.
//
// Reads: with opts.reads the port's reads are logged (byte addresses,
// stand-in reads excluded) for the read check.
'use strict';
const fs = require('fs');
const path = require('path');
const GS = require('./game-state.js');
const { GameMem, HEAP_BASE } = require('./game-mem.js');
const GT = require('./game-text.js');
const Rt = require('./game-rt.js');
// the streams' ports: game-stream.js, with MESSAGE (game-util.js) for the
// writes into a message
const STREAM_PORTS = Object.assign({ 0x009740c0: (R, _, n) => R.newMem(n) }, require('./game-stream.js').PORTS,
  require('./game-util.js').PORTS);
// FILE_STREAM, DATA_STREAM and the two MESSAGE vftables
const STREAM_VTS = new Set([require('./game-stream.js').VT_FILE_STREAM, require('./game-stream.js').VT_DATA_STREAM, 0x00c462b8, 0x00c46558]);
// no files behind the streams here: a stream port that needs one stops
class NoFile extends Error {}
const noFile = () => { throw new NoFile('no file'); };
const NO_FILES = new Proxy({}, { get: () => noFile });
// a record's ranges as [addr, n, bytes]
function rangesOf(rec) {
  const pay = rec.payload;
  return rec.header.ranges.map(([r, off, n, po]) => [(BASE[r] + off) >>> 0, n, pay.subarray(po, po + n)]);
}

const ROOT = path.resolve(__dirname, '../..');
const dirOf = save => path.join(ROOT, 'copy/game-oracle/w1c', save);
const STACK_LO = 0x30000000, TEB_LO = 0x0efe0000, TEB_HI = 0x0efe1000;
const BASE = { data: 0x00d09000, heap: HEAP_BASE, stack: STACK_LO, teb: TEB_LO };

function available(save = '222') {
  return fs.existsSync(path.join(dirOf(save), 'index.json'));
}
function index(save = '222') {
  return JSON.parse(fs.readFileSync(path.join(dirOf(save), 'index.json'), 'utf8'));
}
function readRecord(save, n) {
  return GS.decode(new Uint8Array(fs.readFileSync(path.join(dirOf(save), String(n).padStart(5, '0') + '.cmgs'))));
}

const u32s = (pay, off, k) => {
  const out = new Array(k);
  const dv = new DataView(pay.buffer, pay.byteOffset + off, 4 * k);
  for (let i = 0; i < k; i++) out[i] = dv.getUint32(4 * i, true);
  return out;
};

// The proto methods, for the harness's own access (never logged).
const P = GameMem.prototype;
const raw = {
  u8: (m, a) => P.u8.call(m, a),
  w8: (m, a, v) => P.w8.call(m, a, v),
};

// Write a record's byte ranges into m; returns [[addr, bytes]].
function writeRanges(m, rec) {
  const h = rec.header, pay = rec.payload;
  const heap = h.regions.heap;
  if (heap && HEAP_BASE + heap[1] > m.heap.end) m._grow(HEAP_BASE + heap[1]);
  const out = [];
  for (const [r, off, n, po] of h.ranges) {
    const a = (BASE[r] + off) >>> 0;
    const b = pay.subarray(po, po + n);
    P.write.call(m, a, b);
    out.push([a, b]);
  }
  return out;
}
// The allocator of a record (sizes as a delta).
function applyAlloc(m, rec) {
  const h = rec.header, pay = rec.payload, s = h.sizes;
  const A = m.arena;
  if (s.reset) A.sizes = new Map();
  const set = u32s(pay, s.set[0], 2 * s.set[1]);
  for (let i = 0; i < s.set[1]; i++) A.sizes.set(set[2 * i], set[2 * i + 1]);
  for (const a of u32s(pay, s.del[0], s.del[1])) A.sizes.delete(a);
  A.free = new Map(h.free.map(([cap, po, k]) => [cap, u32s(pay, po, k)]));
  A.brk = h.brk;
  A.live = h.live;
}
const allocChanges = rec => rec.header.sizes.set[1] + rec.header.sizes.del[1];

// A memory following the records, from record 0 (full).
function start(save = '222') {
  const r0 = readRecord(save, 0);
  const st = GS.applyRecord(GS.emptyState(), r0);
  const m = GameMem.fromState(st, { withStack: true, slack: 32 << 20 });
  m.mapRdata();
  return m;
}
function follow(m, rec) {
  writeRanges(m, rec);
  applyAlloc(m, rec);
}

// Logging: every write keeps the first old byte; allocations keep the old
// bytes of the block they take; reads are noted when asked.
function instrument(m, opts) {
  const undo = new Map();
  const reads = opts.reads ? new Set() : null;
  const st = { undo, reads, allocTouched: false, preAlloc: null, quiet: 0 };
  const keep = (a, n) => {
    for (let i = 0; i < n; i++) {
      const x = (a + i) >>> 0;
      if (!undo.has(x)) undo.set(x, raw.u8(m, x));
    }
  };
  const noteRead = (a, n) => { if (reads && !st.quiet) for (let i = 0; i < n; i++) reads.add((a + i) >>> 0); };
  const snapAlloc = () => {
    if (st.preAlloc) return;
    const A = m.arena;
    st.preAlloc = { sizes: new Map(A.sizes), free: new Map([...A.free].map(([k, v]) => [k, v.slice()])), brk: A.brk, live: A.live };
  };
  st.snapAlloc = snapAlloc;
  m.w8 = (a, v) => { keep(a, 1); P.w8.call(m, a, v); };
  m.w16 = (a, v) => { keep(a, 2); P.w16.call(m, a, v); };
  m.w32 = (a, v) => { keep(a, 4); P.w32.call(m, a, v); };
  m.write = (a, b) => { keep(a, b.length); P.write.call(m, a, b); };
  m.copy = (d, s, n) => { noteRead(s, n); keep(d, n); P.copy.call(m, d, s, n); };
  for (const [k, n] of [['u8', 1], ['i8', 1], ['u16', 2], ['i16', 2], ['u32', 4], ['i32', 4]]) {
    const f = P[k];
    m[k] = a => { noteRead(a, n); return f.call(m, a); };
  }
  m.read = (a, n) => { noteRead(a, n); return P.read.call(m, a, n); };
  const cap = n => require('./game-mem.js').capacity(n >>> 0);
  m.alloc = (size, fill = 0) => {
    snapAlloc();
    st.allocTouched = true;
    const n = cap(size);
    const fl = m.arena.free.get(n);
    const at = fl && fl.length ? fl[fl.length - 1] : m.arena.brk;
    if (at + n > m.heap.end) m._grow(at + n);
    keep(at, n);
    return P.alloc.call(m, size, fill);
  };
  m.malloc = size => m.alloc(size);
  m.free = p => { snapAlloc(); st.allocTouched = true; return P.free.call(m, p); };
  m.realloc = (p, n) => {
    snapAlloc();
    st.allocTouched = true;
    const A = m.arena, old = A.sizes.get(p >>> 0);
    if (p && old !== undefined) {
      const c0 = cap(old), c1 = cap(n);
      if (c0 !== c1 && (p >>> 0) + c0 === A.brk && c1 > c0) {
        if (p + c1 > m.heap.end) m._grow(p + c1);
        keep(p + c0, c1 - c0);
      }
    }
    return P.realloc.call(m, p, n);
  };
  return st;
}
function uninstrument(m) {
  for (const k of ['w8', 'w16', 'w32', 'write', 'copy', 'u8', 'i8', 'u16', 'i16', 'u32', 'i32', 'read',
    'alloc', 'malloc', 'free', 'realloc']) delete m[k];
}

const hex = v => '0x' + (v >>> 0).toString(16);

// Bytes of stack arguments per function (its ret imm16; the two cdecl
// ones by their callers). The argument slots belong to the callee: some
// reuse them as locals (0097a6f0 keeps a pointer in one), so they are
// part of the callee's frame and not compared.
const ARG_BYTES = {
  0x0047a710: 12, 0x00480da0: 4, 0x0047aff0: 12, 0x0047b040: 8, 0x0047bd50: 4, 0x0047f480: 4, 0x0048c9c0: 4,
  0x004b1710: 4, 0x00979f40: 8, 0x00979f90: 4, 0x0097a030: 4, 0x0097a6f0: 8, 0x0097aa40: 4, 0x0097ab00: 4,
  0x0097ac50: 4, 0x0097b030: 4, 0x0097b290: 8, 0x0097b4b0: 8, 0x0097b580: 8, 0x0097c910: 8, 0x0097cb50: 12,
  0x0097cbb0: 4, 0x0097cc10: 4, 0x0097cd70: 4, 0x0097cdd0: 4, 0x0097ce90: 4, 0x0097cf10: 4, 0x0097d810: 8,
  0x0097f010: 4, 0x009be530: 4, 0x009c63a0: 20, 0x009c6410: 20, 0x009c64c0: 4, 0x009c6560: 20, 0x009c65f0: 8,
  0x009c68a0: 20,
};

// Run the recorded call `pre` (its inner records and its post), on m.
// Returns { ok, func, ord, ctx, problems: [...], reads }.
function runCall(m, pre, inner, post, opts = {}) {
  const meta = pre.header.meta;
  const func = parseInt(meta.func, 16);
  const port = GT.PORTS[func];
  const res = { func: meta.func, ord: meta.ord, ctx: meta.ctx, problems: [] };
  if (!port) { res.problems.push('no port'); return res; }
  const E = meta.esp >>> 0;
  const st = instrument(m, opts);
  const recs = [];          // the records inside the call, in order, with their ranges written
  let k = 0;
  // The stream calls run W1-D's ports (src/game/game-stream.js) on m, at
  // the original's esp; their arguments, writes and al must match the
  // original's record of the call. A call that would reach the file itself
  // (a buffer refill) has no file here: it is replayed from the record
  // (res.replayed counts them).
  const standIn = (callee, check) => (mm, stream, v) => {
    const dpre = inner[k], dpost = inner[k + 1];
    k += 2;
    if (!dpre || dpre.header.meta.kind !== 'dpre' || parseInt(dpre.header.meta.callee, 16) !== callee) {
      throw new Error(`stand-in ${hex(callee)}: the original made no such call here`);
    }
    const dm = dpre.header.meta;
    if ((dm.ecx >>> 0) !== (stream >>> 0)) res.problems.push(`stand-in ${hex(callee)}: stream ${hex(stream)} != ${hex(dm.ecx)}`);
    if (!check(dm.args[0] >>> 0, v >>> 0)) res.problems.push(`stand-in ${hex(callee)}: argument ${hex(v)} != ${hex(dm.args[0])}`);
    if (allocChanges(dpost) || dpost.header.brk !== dpre.header.brk) throw new Error('stand-in: the stream call allocated');
    recs.push(dpre);
    st.quiet++;
    let al = null;
    // (the targeted cases' streams are not in their records: no stream
    // vftable there)
    if (!opts.recordedStreams && STREAM_VTS.has(P.u32.call(m, stream >>> 0))) {
      // the port, on a copy of its effect: undone if it needs the file
      const mark = new Map();
      const w8 = m.w8, w16 = m.w16, w32 = m.w32, write = m.write;
      const note = (a, n) => { for (let i = 0; i < n; i++) { const x = (a + i) >>> 0; if (!mark.has(x)) mark.set(x, raw.u8(m, x)); } };
      m.w8 = (a, x) => { note(a, 1); w8(a, x); };
      m.w16 = (a, x) => { note(a, 2); w16(a, x); };
      m.w32 = (a, x) => { note(a, 4); w32(a, x); };
      m.write = (a, b) => { note(a, b.length); write(a, b); };
      try {
        const R = new Rt.Runtime(m, NO_FILES, dm.esp >>> 0).register(STREAM_PORTS);
        al = R.call(callee, stream >>> 0, v >>> 0) & 0xff;
      } catch (e) {
        if (!(e instanceof NoFile)) throw e;
        for (const [x, b] of mark) raw.w8(m, x, b);
        al = null;
      } finally {
        m.w8 = w8; m.w16 = w16; m.w32 = w32; m.write = write;
      }
      if (al !== null) {
        res.real = (res.real || 0) + 1;
        // the port's bytes against the original's; the stack below the text
        // call's arguments is the text call's frame, compared no more here
        // than for the text call itself
        const lo = (E + 4 + (ARG_BYTES[func] || 0)) >>> 0;
        const want = new Map();
        for (const [a, n0, b] of rangesOf(dpost)) for (let i = 0; i < n0; i++) want.set((a + i) >>> 0, b[i]);
        for (const x of mark.keys()) if (!want.has(x)) want.set(x, mark.get(x));
        for (const [x, b] of want) {
          if (x >= STACK_LO && x < lo) continue;
          if (raw.u8(m, x) !== b) { res.problems.push(`stream ${hex(callee)}: byte ${hex(x)} ${raw.u8(m, x).toString(16)} != ${b.toString(16)}`); break; }
        }
        if (al !== (dpost.header.meta.eax & 0xff)) res.problems.push(`stream ${hex(callee)}: al ${al} != ${dpost.header.meta.eax & 0xff}`);
      } else res.replayed = (res.replayed || 0) + 1;
    } else if (!opts.recordedStreams) res.replayed = (res.replayed || 0) + 1;
    // the original's changes, as the record has them (also after the port,
    // so a difference reported above does not spoil the rest of the call)
    for (const [a, b] of writeRanges(m, dpost)) for (let i = 0; i < b.length; i++) {
      const x = (a + i) >>> 0;
      if (!st.undo.has(x)) st.undo.set(x, b[i]);
    }
    st.quiet--;
    recs.push(dpost);
    return dpost.header.meta.eax & 0xff;
  };
  const io = {
    [GT.READ_I32]: standIn(GT.READ_I32, (a, v) => a === v),
    [GT.READ_U16]: standIn(GT.READ_U16, (a, v) => a === v),
    [GT.WRITE_LEN]: standIn(GT.WRITE_LEN, (a, v) => a === v),
    [GT.WRITE_UNIT]: standIn(GT.WRITE_UNIT, (a, v) => (a & 0xffff) === (v & 0xffff)),
  };
  let ret;
  try {
    ret = port(m, meta.ecx >>> 0, meta.args.map(x => x >>> 0), { io, frame: E });
  } catch (e) {
    res.problems.push('throws: ' + String(e && e.message || e).slice(0, 200));
  }
  if (k < inner.length) res.problems.push(`stand-in: ${(inner.length - k) / 2} stream calls of the original not made`);
  for (let i = k; i < inner.length; i++) recs.push(inner[i]);
  recs.push(post);
  res.reads = st.reads;
  uninstrument(m);

  // expected bytes: the last record inside the call that covers a byte;
  // else the byte as it was before the call
  const want = new Map();
  for (const r of recs) {
    const h = r.header, pay = r.payload;
    for (const [rg, off, n, po] of h.ranges) {
      const a = (BASE[rg] + off) >>> 0;
      for (let i = 0; i < n; i++) want.set((a + i) >>> 0, pay[po + i]);
    }
  }
  for (const [a, old] of st.undo) if (!want.has(a)) want.set(a, old);
  const frameEnd = (E + 4 + (ARG_BYTES[func] || 0)) >>> 0;
  const heapEnd = HEAP_BASE + post.header.regions.heap[1];
  if (heapEnd > m.heap.end) m._grow(heapEnd);
  let bad = 0;
  const first = [];
  for (const [a, w] of want) {
    const callee = a >= STACK_LO && a < frameEnd;
    const teb = a >= TEB_LO && a < TEB_HI;
    const got = raw.u8(m, a);
    if (!callee && !teb && got !== w) {
      bad++;
      if (first.length < 8) first.push(`${hex(a)} ${got.toString(16)}!=${w.toString(16)}`);
    }
    raw.w8(m, a, w);
  }
  if (bad) res.problems.push(`bytes ${bad}: ${first.join(' ')}`);

  // return value
  const kind = GT.RET[func];
  const eax = post.header.meta.eax >>> 0;
  if (kind === 'u32' && (ret >>> 0) !== eax) res.problems.push(`eax ${hex(ret)} != ${hex(eax)}`);
  if (kind === 'u8' && ((ret & 0xff) >>> 0) !== (eax & 0xff)) res.problems.push(`al ${hex(ret)} != ${hex(eax & 0xff)}`);

  // allocator
  const changed = st.allocTouched || recs.some(r => allocChanges(r) || r.header.brk !== pre.header.brk);
  if (changed) {
    const got = { sizes: m.arena.sizes, free: m.arena.free, brk: m.arena.brk, live: m.arena.live };
    const before = st.preAlloc ? st.preAlloc.sizes : new Map(m.arena.sizes);
    const wantSizes = new Map(before);
    for (const r of recs) {
      const s = r.header.sizes, pay = r.payload;
      const set = u32s(pay, s.set[0], 2 * s.set[1]);
      for (let i = 0; i < s.set[1]; i++) wantSizes.set(set[2 * i], set[2 * i + 1]);
      for (const a of u32s(pay, s.del[0], s.del[1])) wantSizes.delete(a);
    }
    const h = post.header;
    const wantFree = new Map(h.free.map(([cap, po, kk]) => [cap, u32s(post.payload, po, kk)]));
    const fl = f => JSON.stringify([...f].filter(([, l]) => l.length).sort((p, q) => p[0] - q[0]));
    if (got.sizes.size !== wantSizes.size || [...wantSizes].some(([a, s]) => got.sizes.get(a) !== s)) res.problems.push('allocator: live blocks differ');
    if (fl(got.free) !== fl(wantFree)) res.problems.push('allocator: free lists differ');
    if (got.brk !== h.brk) res.problems.push(`allocator: brk ${hex(got.brk)} != ${hex(h.brk)}`);
    if (got.live !== h.live) res.problems.push(`allocator: live ${got.live} != ${h.live}`);
    m.arena.sizes = wantSizes;
    m.arena.free = wantFree;
    m.arena.brk = h.brk;
    m.arena.live = h.live;
  }
  res.ok = res.problems.length === 0;
  return res;
}

// Every kept call in record order: each(result). opts.filter(meta) picks
// which calls run the port (the others are only followed); opts.stopOnFail
// ends at the first failing call. Returns totals.
function replay(save = '222', opts = {}, each = null) {
  const idx = index(save).records;
  const m = start(save);
  const out = { calls: 0, ok: 0, failed: [], byFunc: {} };
  let i = 0;
  while (i < idx.length) {
    const r = idx[i];
    if (r.kind !== 'pre') { follow(m, readRecord(save, i)); i++; continue; }
    // the call's records: pre .. post
    let j = i + 1;
    while (idx[j].kind !== 'post') j++;
    const pre = readRecord(save, i);
    follow(m, pre);
    const inner = [];
    for (let q = i + 1; q < j; q++) inner.push(readRecord(save, q));
    const post = readRecord(save, j);
    if (opts.filter && !opts.filter(pre.header.meta)) {
      for (const x of inner) follow(m, x);
      follow(m, post);
    } else {
      const res = runCall(m, pre, inner, post, opts);
      out.calls++;
      const f = (out.byFunc[res.func] = out.byFunc[res.func] || { calls: 0, ok: 0 });
      f.calls++;
      if (res.ok) { out.ok++; f.ok++; } else out.failed.push(res);
      if (each) each(res, pre, post);
      if (!res.ok && opts.stopOnFail) return out;
      // the original's post state, whatever the port did
      writeRanges(m, post);
      applyAlloc(m, post);
    }
    i = j + 1;
  }
  return out;
}

module.exports = { available, index, readRecord, start, follow, runCall, replay, instrument, uninstrument, dirOf };
