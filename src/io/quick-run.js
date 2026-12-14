// P7-Q: the quick result (MATCH +8 set; docs/quick-result.md).
//
// quickResult(world, opts) plays a match the way 0061a7e0 does when MATCH
// +8 is set: MATCH::start(0, 1) (008e01d0, start.js) and then the quick
// driver 008ddcf0 (src/core/quick-result.js). `world` is { m, match } of a
// kick-off world before MATCH::start (match-world.js loadWorld of a
// tools/match-oracle/quick_oracle.py kick.json.gz). opts:
//   kits         { club record (stand-in) address: [[first, second], ...] }
//                (the kick document's kits; the club handle's +0x1c is the
//                record): MATCH::start asks kit 0 of each club
//   eventTable   the commentary event table (default: the replays' table,
//                events.js replayEventTable)
//   afterStart   called with (m, match) between start and the driver
// Returns the result read from MATCH_STATS and the teams.
//
// compareQuick(kickDoc, origDoc) (node only) runs it on a kick document and
// checks the memory against the original's (the oracle's changes at the
// end of start and at the end of the driver): heap to its end, globals and
// the stand-in area, byte for byte, and the draws.
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const req = p => (node ? require(p) : root.CMEngineModules.require(p.replace(/^\.\.\//, '')));

  const RANDOM_LOG = 0x427a8;

  function withLog(m, mt, f) {
    const St = req('../core/start.js');
    if (m.hooks.randLog) return f();
    let log = null;
    const hook = v => {
      if (log === null) log = m.u32(mt + RANDOM_LOG);
      St.stepArrayAppend(m, log, v);
    };
    m.hooks.randLog = hook;
    try { return f(); } finally { if (m.hooks.randLog === hook) delete m.hooks.randLog; }
  }

  function kitColourOf(m, kits) {
    return (club, which, idx) => {
      // the club handle's record (+0x1c) is the stand-in the kits are keyed by
      const rec = m.u32(club + 0x1c) >>> 0;
      const list = (kits && (kits[String(rec)] || kits[String(club >>> 0)])) || [];
      const c = (idx << 24) >> 24;
      if (c >= 0 && c < list.length) return list[c][which === 0 ? 1 : 0] >>> 0;
      const first = c === 0 ? which === 0 : which !== 0;
      return m.u32(first ? 0x00d4554c : 0x00d454fc);
    };
  }

  function readResult(m, mt) {
    const st = m.u32(mt + 0x90), home = m.u32(mt + 0x88), away = m.u32(mt + 0x8c);
    return {
      score: [m.i8(st + 0x6c), m.i8(st + 0x72)], half_time: [m.i8(st + 0x6d), m.i8(st + 0x73)],
      codes: [m.u8(st + 0x71), m.u8(st + 0x77)], pens: [m.i8(st + 0x6f), m.i8(st + 0x75)],
      goals: [m.i8(home + 0x4ac), m.i8(away + 0x4ac)],
      minute: m.i32(mt + 0x6b4), end_minute: m.i32(mt + 0x6b8), state: m.u32(mt + 0x6c8) >>> 0,
      random_index: m.i32(mt + 0x4317c),
    };
  }

  // The rate functions' tables are decoded from the code (quick-result.js
  // stackTable), so the code range 008fe8e0 .. 00900270 is mapped into the
  // Mem as one more segment, read-only by use. In node it is read from the
  // exe in copy/ (not in git); elsewhere the caller passes opts.code, a
  // Uint8Array of that range. Every Mem shares the one copy.
  const CODE_LO = 0x008fe8e0, CODE_HI = 0x00900270;
  let codeBytes = null;
  function exeCode() {
    if (codeBytes) return codeBytes;
    const fs = require('fs');
    const path = require('path');
    const d = fs.readFileSync(path.join(__dirname, '..', '..', 'copy', 'CM0304-MC', 'cm0304.exe'));
    const pe = d.readUInt32LE(0x3c);
    if (d.readUInt32LE(pe) !== 0x4550) throw new Error('cm0304.exe: not a PE file');
    const nsec = d.readUInt16LE(pe + 6), opt = pe + 24, optSize = d.readUInt16LE(pe + 20);
    const imageBase = d.readUInt32LE(opt + 28);
    for (let i = 0, s = opt + optSize; i < nsec; i++, s += 40) {
      const va = imageBase + d.readUInt32LE(s + 12), rsize = d.readUInt32LE(s + 16), rptr = d.readUInt32LE(s + 20);
      if (CODE_LO >= va && CODE_HI <= va + rsize) {
        codeBytes = new Uint8Array(d.subarray(rptr + CODE_LO - va, rptr + CODE_HI - va));
        return codeBytes;
      }
    }
    throw new Error('cm0304.exe: code range not in a section');
  }
  function mapCode(m, code) {
    if (m.segments.some(s => s.base === CODE_LO)) return;
    m.addSegment(CODE_LO, code || exeCode());
  }

  function quickResult(world, opts) {
    opts = opts || {};
    const St = req('../core/start.js');
    const QR = req('../core/quick-result.js');
    const EV = req('../core/events.js');
    const { m } = world;
    mapCode(m, opts.code);
    const mt = world.match >>> 0;
    m.eventTable = opts.eventTable || EV.replayEventTable();
    m.w8(mt + 8, 1);
    St.start(m, mt, 0, 1, { kitColour: kitColourOf(m, opts.kits) });
    if (opts.afterStart) opts.afterStart(m, mt);
    withLog(m, mt, () => QR.quickDriver(m, mt));
    return readResult(m, mt);
  }

  // ---- node: compare with the oracle ----------------------------------------

  function compareQuick(kick, orig, opts) {
    opts = opts || {};
    const zlib = require('zlib');
    const MW = require('./match-world.js');
    const world = MW.loadWorld(kick);
    const { m } = world;
    const mt = world.match >>> 0;
    const HEAP = kick.heap_base >>> 0;
    const IMG_LO = 0x00ab5000;
    const segs = () => ({
      heap: m.bytes.slice(0, m.brk - HEAP),
      image: m.image.bytes.slice(),
      standin: m.standin.bytes.slice(0, m.standinLen),
    });
    // expected = before + the oracle's runs, compared on heap, image, standin
    const out = { ok: true, stages: {} };
    function check(stage, before, ch) {
      const after = segs();
      const errs = [];
      if ((m.brk >>> 0) !== (ch.brk >>> 0)) errs.push(`brk ${m.brk.toString(16)} != ${ch.brk.toString(16)}`);
      const exp = { heap: new Uint8Array(Math.max(ch.brk - HEAP, before.heap.length)), image: before.image.slice(), standin: null };
      exp.heap.set(before.heap.subarray(0, Math.min(before.heap.length, exp.heap.length)));
      for (const [a, hx] of ch.heap) exp.heap.set(Buffer.from(hx, 'hex'), a - HEAP);
      const imgBase = m.image.base >>> 0;
      for (const [a, hx] of ch.image) exp.image.set(Buffer.from(hx, 'hex'), a - imgBase);
      const sb = before.standin;
      const sbase = m.standin.base >>> 0;
      let sl = sb.length;
      for (const [a, hx] of ch.standin) sl = Math.max(sl, a - sbase + hx.length / 2);
      exp.standin = new Uint8Array(Math.max(sl, after.standin.length));
      exp.standin.set(sb);
      for (const [a, hx] of ch.standin) exp.standin.set(Buffer.from(hx, 'hex'), a - sbase);
      const cmp = (name, a, b, base) => {
        const n = Math.max(a.length, b.length);
        let count = 0;
        for (let i = 0; i < n; i++) {
          if ((a[i] | 0) !== (b[i] | 0)) {
            if (count < (opts.cap || 12)) errs.push(`${name} ${(base + i).toString(16)}: js ${(a[i] | 0).toString(16)} orig ${(b[i] | 0).toString(16)}`);
            count++;
          }
        }
        if (count > (opts.cap || 12)) errs.push(`${name}: ${count} bytes differ`);
      };
      cmp('heap', after.heap.subarray(0, exp.heap.length), exp.heap, HEAP);
      cmp('image', after.image, exp.image, imgBase);
      cmp('standin', after.standin, exp.standin.subarray(0, Math.max(after.standin.length, sl)), sbase);
      out.stages[stage] = errs;
      if (errs.length) out.ok = false;
    }
    // draws: wrap random_below to trace (value, n)
    const B = require('../core/ball.js');
    const draws = [];
    const R = require('../core/random.js');
    const before0 = segs();
    let before1 = null;
    const res = (() => {
      try {
        return quickResult(world, {
          kits: kick.kits,
          afterStart: () => { check('start', before0, orig.start); before1 = segs(); draws.length = 0; if (opts.trace) opts.trace(draws); },
        });
      } catch (e) { out.ok = false; out.error = String(e && e.stack || e); return null; }
    })();
    if (res) {
      check('end', before1, orig.end);
      out.result = res;
      for (const k of Object.keys(orig.result)) {
        if (JSON.stringify(res[k]) !== JSON.stringify(orig.result[k])) { out.ok = false; (out.resultDiff = out.resultDiff || []).push(k); }
      }
    }
    void B; void R; void zlib;
    return out;
  }

  // ---- node: per-function cases (tools/match-oracle/groups_p7q.py) ----------
  //
  // caseDoc: { group, cases: [{ base, stage, writes, fn, ecx, args, ret,
  // changes: { brk, heap, image, standin } }] }. A base is a copy/quick/<key>
  // kick world; stage "start" is the state after the port's MATCH::start(0,
  // 1), "end" after its quick driver too (both equal to the original's on
  // every whole run). Each case goes back to its stage, writes the case's
  // writes, calls ports[fn](m, ecx, args) and must leave the heap (to its
  // end), the globals and the stand-in area as the original did, returning
  // the same value. Returns { cases, bad: [messages] }; opts.beyond also
  // checks that nothing past those ends was written; opts.stopFirst stops
  // at the first bad case, opts.ports the entry points (src/test/ports-p7q.js),
  // opts.dir the kick worlds (copy/quick).
  const baseCache = new Map();
  function baseWorld(dir, key, stage) {
    const id = `${key}\n${stage}`;
    if (baseCache.has(id)) return baseCache.get(id);
    const MW = require('./match-world.js');
    const path = require('path');
    const QR = req('../core/quick-result.js');
    const St = req('../core/start.js');
    const EV = req('../core/events.js');
    const kick = MW.readDoc(path.join(dir, key, 'kick.json.gz'));
    const { m, match } = MW.loadWorld(kick);
    const mt = match >>> 0;
    mapCode(m);
    m.eventTable = EV.replayEventTable();
    m.w8(mt + 8, 1);
    St.start(m, mt, 0, 1, { kitColour: kitColourOf(m, kick.kits) });
    if (stage === 'end') withLog(m, mt, () => QR.quickDriver(m, mt));
    const HEAP = m.heap.base >>> 0;
    const snap = {
      heap: m.bytes.slice(0, m.brk - HEAP), brk: m.brk >>> 0, sizes: new Map(m.sizes),
      image: m.image.bytes.slice(), standin: m.standin.bytes.slice(0, m.standinLen), standinLen: m.standinLen,
    };
    const b = { m, mt, HEAP, snap, dirtyTo: m.brk >>> 0 };
    if (baseCache.size > 24) baseCache.delete(baseCache.keys().next().value);
    baseCache.set(id, b);
    return b;
  }
  function restoreBase(b) {
    const { m, snap, HEAP } = b;
    m.bytes.set(snap.heap);
    const top = Math.max(b.dirtyTo, m.brk >>> 0);
    if (top > snap.brk) m.bytes.fill(0, snap.brk - HEAP, top - HEAP);
    m.brk = snap.brk; m.sizes = new Map(snap.sizes);
    m.image.bytes.set(snap.image);
    const sl = m.standin.bytes.length;
    m.standin.bytes.set(snap.standin);
    m.standin.bytes.fill(0, snap.standin.length, Math.min(sl, Math.max(m.standinLen, snap.standin.length) + 0x40000));
    m.standinLen = snap.standinLen;
    b.dirtyTo = snap.brk;
  }

  // A case's change list: [[address, hex], ...] as written, or one Buffer
  // of (u32 address, u32 length, bytes) records (packCase, P7-Q4: the
  // mutation runs hold every case at once; the arrays of hex strings took
  // about 2 GB of the heap, mostly the driver groups).
  function* runs(list) {
    if (!Buffer.isBuffer(list)) { for (const [a, hx] of list) yield [a, Buffer.from(hx, 'hex')]; return; }
    for (let o = 0; o < list.length;) {
      const a = list.readUInt32LE(o), n = list.readUInt32LE(o + 4);
      yield [a, list.subarray(o + 8, o + 8 + n)];
      o += 8 + n;
    }
  }
  function packList(list) {
    let n = 0;
    for (const [, hx] of list) n += 8 + hx.length / 2;
    const out = Buffer.allocUnsafeSlow(n);
    let o = 0;
    for (const [a, hx] of list) {
      out.writeUInt32LE(a >>> 0, o); out.writeUInt32LE(hx.length / 2, o + 4);
      o += 8 + out.write(hx, o + 8, 'hex');
    }
    return out;
  }
  function packCase(c) {
    const ch = c.changes;
    // the small fields through a JSON round trip of their own: strings that
    // JSON.parse cut from the document's text keep the whole text alive
    const small = JSON.parse(JSON.stringify(Object.assign({}, c, { writes: [], changes: Object.assign({}, ch, { heap: [], image: [], standin: [] }) })));
    small.writes = packList(c.writes);
    Object.assign(small.changes, { heap: packList(ch.heap), image: packList(ch.image), standin: packList(ch.standin) });
    return small;
  }

  // P7-Q4: the base's writers (own properties over the Mem's, so views
  // made with Object.create see them too) note the highest heap and
  // stand-in offsets written, and the first write anywhere else but the
  // image (which restoreBase copies back whole).
  function trackWrites(b) {
    if (b.track) return;
    const m = b.m, t = b.track = { heap: 0, standin: 0, other: 0 };
    const P = Object.getPrototypeOf(m);
    const hb = m.heap.base >>> 0, hl = m.heap.bytes.length;
    const sb = m.standin.base >>> 0, sl = m.standin.bytes.length;
    const ib = m.image.base >>> 0, il = m.image.bytes.length;
    for (const [f, n] of [['w8', 1], ['w16', 2], ['w32', 4]]) {
      const w = P[f];
      m[f] = function (a, v) {
        a >>>= 0;
        const o = a - hb;
        if (o >= 0 && o < hl) { if (o + n > t.heap) t.heap = o + n; }
        else if (a - sb >= 0 && a - sb < sl) { if (a - sb + n > t.standin) t.standin = a - sb + n; }
        else if (!(a - ib >= 0 && a - ib < il) && !t.other) t.other = a || 1;
        return w.call(this, a, v);
      };
    }
  }
  function compareCases(caseDoc, opts) {
    opts = opts || {};
    const path = require('path');
    const dir = opts.dir || path.join(__dirname, '..', '..', 'copy', 'quick');
    const ports = opts.ports;
    const bad = [];
    let n = 0;
    for (let ci = 0; ci < caseDoc.cases.length; ci++) {
      const c = caseDoc.cases[ci];
      const b = baseWorld(dir, c.base, c.stage);
      if (opts.beyond) trackWrites(b);
      const { m, mt, HEAP } = b;
      restoreBase(b);
      for (const [a, bs] of runs(c.writes)) {
        for (let k = 0; k < bs.length; k++) m.w8((a + k) >>> 0, bs[k]);
      }
      const before = { heap: m.bytes.slice(0, Math.max(m.brk, c.changes.brk) - HEAP), image: m.image.bytes.slice(),
        standin: m.standin.bytes.slice(0, m.standinLen) };
      const port = ports[c.fn];
      if (!port) throw new Error(`no port for ${c.fn}`);
      let got, err = null;
      try { got = withLog(m, mt, () => port(m, c.ecx >>> 0, c.args)); } catch (e) { err = e; }
      b.dirtyTo = Math.max(b.dirtyTo, m.brk >>> 0);
      n++;
      const tag = `${caseDoc.group} case ${ci} (${c.base} ${c.stage} ${c.fn})`;
      if (err) {
        bad.push(`${tag}: threw ${String(err && err.message || err).slice(0, 160)}`);
        if (opts.beyond) {
          const t = b.track;
          if (t.heap > before.heap.length) m.bytes.fill(0, before.heap.length, t.heap);
          if (t.standin > before.standin.length) m.standin.bytes.fill(0, before.standin.length, t.standin);
          t.heap = 0; t.standin = 0; t.other = 0;
        }
        if (opts.stopFirst) break;
        continue;
      }
      const errs = [];
      if (c.ret !== null && c.ret !== undefined) {
        const norm = c.ret < 0 ? (got | 0) : (got >>> 0);
        if (norm !== c.ret) errs.push(`returned ${got}, original ${c.ret}`);
      }
      if ((m.brk >>> 0) !== (c.changes.brk >>> 0)) errs.push(`brk ${(m.brk >>> 0).toString(16)} != ${(c.changes.brk >>> 0).toString(16)}`);
      const expHeap = before.heap;
      for (const [a, bs] of runs(c.changes.heap)) expHeap.set(bs, a - HEAP);
      const gotHeap = m.bytes.subarray(0, expHeap.length);
      const expImg = before.image;
      const ib = m.image.base >>> 0;
      for (const [a, bs] of runs(c.changes.image)) expImg.set(bs, a - ib);
      const sbase = m.standin.base >>> 0;
      let sl = before.standin.length;
      for (const [a, bs] of runs(c.changes.standin)) sl = Math.max(sl, a - sbase + bs.length);
      sl = Math.max(sl, m.standinLen);
      const expSt = new Uint8Array(sl);
      expSt.set(before.standin);
      for (const [a, bs] of runs(c.changes.standin)) expSt.set(bs, a - sbase);
      const first = (x, y, base, name) => {
        if (Buffer.compare(Buffer.from(x.buffer, x.byteOffset, x.length), Buffer.from(y.buffer, y.byteOffset, y.length)) === 0) return;
        let i = 0;
        while (i < x.length && x[i] === y[i]) i++;
        errs.push(`${name} ${(base + i).toString(16)}: port ${x[i]} original ${y[i]}`);
      };
      first(gotHeap, expHeap, HEAP, 'heap');
      first(m.image.bytes, expImg, ib, 'image');
      first(m.standin.bytes.subarray(0, sl), expSt, sbase, 'standin');
      // opts.beyond (P7-Q4, the mutation runs): nothing may be written past
      // the compared end of the heap or of the stand-in area, nor outside
      // the heap, image and stand-ins. Such a write is a difference too, and
      // restoreBase does not undo it: it stayed in the base for every later
      // case of the process, which then failed on cases that never reach the
      // mutated code (P7-Q3's false kills). The base's writers note the
      // highest offset written (trackWrites); the bytes from the compared
      // end to it must still be zero. They are reported and cleared.
      if (opts.beyond) {
        const t = b.track;
        const rest = (buf, from, to, base, name) => {
          if (to <= from) return;
          const tail = buf.subarray(from, to);
          let i = 0;
          while (i < tail.length && tail[i] === 0) i++;
          if (i < tail.length) errs.push(`${name} past the end written at ${(base + from + i).toString(16)}`);
          tail.fill(0);
        };
        rest(m.bytes, expHeap.length, t.heap, HEAP, 'heap');
        rest(m.standin.bytes, sl, t.standin, sbase, 'standin');
        if (t.other) errs.push(`written outside the heap, image and stand-ins at ${t.other.toString(16)}`);
        t.heap = 0; t.standin = 0; t.other = 0;
      }
      if (errs.length) { bad.push(`${tag}: ${errs.join('; ')}`); if (opts.stopFirst) break; }
    }
    return { cases: n, bad };
  }

  const api = { quickResult, readResult, compareQuick, compareCases, _internal: { baseWorld, restoreBase, withLog, mapCode, trackWrites, packCase } };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMQuickRun = api;
})(this);
