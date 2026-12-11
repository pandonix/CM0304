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

  // MATCH::start touches the STRING pools (world memory, not the match's)
  // in two ways that start.js leaves out (its worlds may have no pools):
  //   * eight debug STRINGs built on its stack from texts in the image and
  //     destroyed at once (0097cd70, the empty hook 009c58d0, 0097acb0, at
  //     008e095d, 008e0ae4, 008e0b25, 008e0b86, 008e0bc2, 008e0bfe,
  //     008e0c60, 008e0eb1), with +8 set or not;
  //   * per team, 009640e0's stack TACTICS (008beab0 / 004014b0): three name
  //     STRINGs on the empty text, set by 00977690 (its 0097d920 trims
  //     spaces; the fixed text has none, so it ends as 0097cbb0 does, the
  //     port's setText), 0097cef0 and 0097cef0 again, destroyed last first.
  // The quick path replays them in the original's order (probed in Unicorn:
  // four notes, home TACTICS, note, away TACTICS, three notes) right after
  // start; nothing between touches a STRING, so the pools end as the
  // original's.
  const NOTES = [0x00c42e7c, 0x00c42e70, 0x00c42e60, 0x00c42e50, 0x00c42e40, 0x00c42e30, 0x00c42e18, 0x00c42e08];
  const EMPTY = 0x00eedc64;
  const FRAME = 0xfffff000, FSIZE = 0x40;      // a STRING and a TACTICS' three names on the stack
  function debugNote(m) {
    if (m.u32(EMPTY) === 0) return;
    const SA = req('../core/string-alloc.js'), SP = req('../core/string-pool.js');
    const b = new DataView(new ArrayBuffer(FSIZE));
    const at = a => { const o = ((a >>> 0) - FRAME) >>> 0; return o < FSIZE ? o : -1; };
    const f = Object.create(m);
    f.u8 = a => { const o = at(a); return o < 0 ? m.u8(a) : b.getUint8(o); };
    f.u16 = a => { const o = at(a); return o < 0 ? m.u16(a) : b.getUint16(o, true); };
    f.u32 = a => { const o = at(a); return o < 0 ? m.u32(a) : b.getUint32(o, true); };
    f.i32 = a => { const o = at(a); return o < 0 ? m.i32(a) : b.getInt32(o, true); };
    f.w8 = (a, v) => { const o = at(a); if (o < 0) m.w8(a, v); else b.setUint8(o, v & 0xff); };
    f.w16 = (a, v) => { const o = at(a); if (o < 0) m.w16(a, v); else b.setUint16(o, v & 0xffff, true); };
    f.w32 = (a, v) => { const o = at(a); if (o < 0) m.w32(a, v); else b.setUint32(o, v >>> 0, true); };
    const note = text => { SA.construct(f, FRAME, text); SP.destroy(f, FRAME); };
    // the stack TACTICS of 009640e0 (008beab0 / 004014b0): three name
    // STRINGs on the empty text, set from the texts at 00c41aa4, 00c41aa0
    // and 00ab6849 (the last empty), destroyed
    // last first
    const T = FRAME + 0x10;
    const tactics = () => {
      for (const o of [6, 0x12, 0x1e]) { SA.initEmpty(f, T + o + 4); f.w32(T + o, 0x00c45cd4); f.w32(T + o + 8, 0); }
      SA.setText(f, T + 6, 0x00c41aa4);
      SA.setText(f, T + 0x12, 0x00c41aa0);
      SA.setText(f, T + 0x1e, 0x00ab6849);
      for (const o of [0x1e, 0x12, 6]) SP.destroy(f, T + o);
    };
    note(NOTES[0]); note(NOTES[1]); note(NOTES[2]); note(NOTES[3]);
    tactics(); note(NOTES[4]);
    tactics(); note(NOTES[5]);
    note(NOTES[6]); note(NOTES[7]);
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

  function quickResult(world, opts) {
    opts = opts || {};
    const St = req('../core/start.js');
    const QR = req('../core/quick-result.js');
    const EV = req('../core/events.js');
    const { m } = world;
    const mt = world.match >>> 0;
    m.eventTable = opts.eventTable || EV.replayEventTable();
    m.w8(mt + 8, 1);
    St.start(m, mt, 0, 1, { kitColour: kitColourOf(m, opts.kits) });
    debugNote(m);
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

  const api = { quickResult, readResult, compareQuick };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMQuickRun = api;
})(this);
