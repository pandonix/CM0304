// W1-M2: the leg-M2 ports of the remaining small manager loads (src/game/
// game-db-mgrs2.js) against the original, on save 222.
//
// Each manager load is one step of the load-game function 0043bb30 (pre
// records of copy/game-oracle/steps/222, tools/game-oracle/w1m2_trace.py):
// it is called once, so its in and out records in the call-level trace of
// the step are the whole step (G5): the port runs from the in state with
// every callee ported, and the out state must equal the original's
// (.data, heap, allocator, files, the caller's stack, eax). The step's
// own callees are compared at their sampled calls too, with read checks.
// Each step also has a reverse check: a fault planted in it must be
// reported as a difference.
//
// Fixtures (copy/, save-derived, not in git; tests skip without them):
//   copy/game-oracle/w1m2/<step>.trace  the sampled call-level trace of the
//       step, <step>.json, and its read checks (<step>.reads.json).
// W1M2_ONLY=<hex address>[,...] checks some ports only; W1M2_PART=trace |
// plant selects the kind of test; W1M2_STEP=<step>[,...] some steps only.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const T = require('./game-trace.js');
const { register } = require('./game-dbm2-link.js');

const ROOT = path.join(__dirname, '..', '..');
const W1M2 = path.join(ROOT, 'copy', 'game-oracle', 'w1m2');
const ONLY = process.env.W1M2_ONLY ? new Set(process.env.W1M2_ONLY.split(',').map(x => parseInt(x, 16))) : null;
const PART = process.env.W1M2_PART || 'all';
const STEPS_ONLY = process.env.W1M2_STEP ? new Set(process.env.W1M2_STEP.split(',')) : null;
// the thread block (fs:[0]: W1-J1's ports link their SEH frames there)
const TEB = 0x0efe0000;
const addTeb = R => R.m.addSegment(TEB, new Uint8Array(0x1000));

// the steps ported so far: trace name -> the manager load (whole step)
const STEPS = {
  notes: [0x006508f0, 'NOTES_MANAGER::load'],
  edit: [0x005e1d40, 'EDIT_SESSION_MANAGER::load'],
  fog: [0x005ecfa0, 'FOG_OF_WAR_MANAGER::load'],
  contract: [0x005da650, 'CONTRACT_MANAGER::load'],
  hnp: [0x006071b0, 'HUMAN_NON_PLAYER_MANAGER::load'],
  m5e00: [0x005e00e0, '005e00e0 load'],
  m5eb6: [0x005eb600, '005eb600 load'],
  media: [0x0061d240, 'MEDIA_COMMENT_MANAGER::load'],
  finance: [0x005e9270, 'FINANCE_MANAGER::load'],
  weather: [0x006df250, 'WEATHER_MANAGER::load'],
  awol: [0x005d7d50, 'AWOL_MANAGER::load'],
  simstats: [0x006a5920, 'SIMULATED_STATS_MANAGER::create'],
  hof: [0x00606530, 'hall of fame load (00606530)'],
  shortlist: [0x006963a0, 'shortlist load (006963a0)'],
  injury: [0x00610d40, 'injury manager load (00610d40)'],
  m6126: [0x006126b0, '006126b0 load'],
  officials: [0x00653810, 'official manager load (00653810)'],
};

// call depths of the traced functions (a pass per depth keeps one call's
// runtime at a time: see game-dbj2.test.js)
function groups(file, spec, want) {
  const d = new Map();
  for (const rec of T.records(file)) {
    const e = rec.header.meta;
    if (e.ev !== 'in' || !spec[parseInt(e.f, 16)]) continue;
    const f = parseInt(e.f, 16);
    if (!d.has(f)) d.set(f, new Set());
    d.get(f).add(e.depth);
  }
  const g = new Map();
  for (const [f, ds] of d) {
    if (!want(f)) continue;
    const key = ds.size === 1 ? 'd' + [...ds][0] : 'f' + f;
    if (!g.has(key)) g.set(key, []);
    g.get(key).push(f);
  }
  return [...g.values()];
}
const bad = res => Object.entries(res).filter(([, r]) => r.ok !== r.calls)
  .map(([a, r]) => `${(+a).toString(16)}: ${r.calls - r.ok}/${r.calls} ${JSON.stringify(r.bad.slice(0, 2))}`);

// Reverse checks: a fault planted in a step makes it differ.
const wrap = (addr, f) => R => { const g = R.port(addr); R.register({ [addr]: (R2, ...a) => f(g, R2, ...a) }); };
const nth = (addr, k, f) => R => { let n = 0; wrap(addr, (g, R2, ...a) => f(g, R2, n++ === k, ...a))(R); };
// Each plant notes the value it changed in `planted` (the test asserts it
// was not 0 on save 222, so that the change cannot vanish into a field
// the save leaves 0), unless it is not a value change (`open`: the stream
// left open).
let planted = [];
const W = { u8: ['u8', 'w8'], u16: ['u16', 'w16'], u32: ['u32', 'w32'] };
// after the k-th call of the stream read `addr` (width w), the value it
// read flipped by bit
const RDW = { 0x009741a0: 'u8', 0x009741b0: 'u16', 0x00974210: 'u32' };
const flipRead = (addr, k, bit) => nth(addr, k, (g, R2, hit, s, d) => {
  const r = g(R2, s, d);
  if (hit) { const [rd, wr] = W[RDW[addr]]; const v = R2.m[rd](d >>> 0); planted.push(v); R2.m[wr](d >>> 0, v ^ bit); }
  return r;
});
// after the k-th call of addr, the u32 at where(R, first argument) flipped
const flipAfter = (addr, k, where, bit) => nth(addr, k, (g, R2, hit, t, ...a) => {
  const r = g(R2, t, ...a);
  if (hit) { const p = where(R2, t, ...a) >>> 0; const v = R2.m.u32(p); planted.push(v); R2.m.w32(p, (v ^ bit) >>> 0); }
  return r;
});
// the stream never closed nor destroyed: 00975390 and 00401170 do nothing
const leaveOpen = R => { planted.push('open'); R.register({ 0x00975390: () => 1, 0x00401170: () => 1 }); };
const PLANTS = {
  // notes (its reference +0x20 is 0 and its count -1 on save 222), edit
  // (its u16 read fails at once) and media (all three counts 0) have no
  // heap or .data effect on save 222: the stream left open
  notes: leaveOpen,
  edit: leaveOpen,
  media: leaveOpen,
  // fog: the byte +8 (the only value the step writes; 0 on save 222, a
  // flip cannot vanish) one bit off
  fog: R => { planted.push('fog'); flipRead(0x009741a0, 0, 1)(R); },
  // contract: the first entry's u32 +0 one bit off
  contract: flipRead(0x00974210, 2, 1),
  // hnp: the slot of the first person appended (005ea270) one bit off
  hnp: flipAfter(0x005ea270, 0, (R2, a) => R2.m.u32(a + 4), 4),
  // 005e00e0: the new list's vftable (written by the step) one bit off
  // after the count read
  m5e00: flipAfter(0x00974210, 0, R2 => R2.m.u32(0x00d51564), 1),
  // 005eb600: the byte-block count one bit off (one byte more read)
  m5eb6: flipRead(0x00974210, 0, 1),
  // finance: the first entry's u32 +4 one bit off
  finance: flipRead(0x00974210, 3, 1),
  // weather: the first nonzero draw of 0..2 (a fourth byte) changed
  weather: R => {
    const g = R.port(0x00982790);
    let done = false;
    R.register({ 0x00982790: (R2, gen, n) => {
      const r = g(R2, gen, n);
      if (!done && n === 3 && (r & 0xff)) { done = true; planted.push(r); return (r + 1) % 3; }
      return r;
    } });
  },
  // awol: the first list's vftable (written by the step) one bit off,
  // after the stream's last close
  awol: flipAfter(0x00975390, 0, R2 => R2.m.u32(0x00d514c4), 1),
  // simstats: the first league's first value (added to its list) one bit
  // off
  simstats: flipRead(0x00974210, 1, 1),
  // hof: the 5th u32 read (an entry's +0x28) one bit off
  hof: flipRead(0x00974210, 4, 1),
  // shortlist: the 2nd byte read (an entry's byte +0) one bit off
  shortlist: flipRead(0x009741a0, 1, 1),
  // injury: the first u16 read (a date's day) one bit off
  injury: flipRead(0x009741b0, 0, 1),
  // 006126b0: the 2nd u16 read (an entry's u16 +8) one bit off
  m6126: flipRead(0x009741b0, 1, 0x10),
  // officials (no stream): after 00652130 the official count +0x18 of the
  // manager's list one bit off
  officials: flipAfter(0x00652130, 0, (R2, t) => t + 0x18, 1),
};

for (const [name, [top, label]] of Object.entries(STEPS)) {
  if (STEPS_ONLY && !STEPS_ONLY.has(name)) continue;
  const FILE = path.join(W1M2, name + '.trace');
  const HAVE = fs.existsSync(FILE);
  if (PART !== 'plant') {
    test(`M2 ports equal the original at every recorded call of step ${name} (${label}: the whole step)`, { skip: !HAVE && 'no ' + FILE }, () => {
      const { spec } = require('./game-dbm2-spec.js');
      const meta = JSON.parse(fs.readFileSync(FILE.replace(/\.trace$/, '.json'), 'utf8'));
      const rf = FILE.replace(/\.trace$/, '.reads.json');
      const reads = fs.existsSync(rf) ? JSON.parse(fs.readFileSync(rf, 'utf8')) : null;
      const res = {};
      for (const only of groups(FILE, spec, f => !ONLY || ONLY.has(f))) {
        Object.assign(res, T.check(FILE, spec, register, { reads, hook: addTeb, only }));
      }
      assert.deepStrictEqual(bad(res), []);
      assert.deepStrictEqual(meta.rerun_differs, []);
      for (const [a, n] of Object.entries(meta.kept)) {
        const f = parseInt(a, 16);
        if (spec[f] && (!ONLY || ONLY.has(f))) assert.strictEqual(res[f] && res[f].calls, n, a);
      }
      // the manager load is the whole step: called once, compared
      if (!ONLY || ONLY.has(top)) assert.strictEqual(res[top] && res[top].ok, 1, label);
      assert.ok(reads && Object.keys(reads).length > 0);
    });
  }
  if (PART !== 'trace' && PLANTS[name]) {
    test(`reverse check: a fault planted in step ${name} (${label}) is reported`, { skip: !HAVE && 'no ' + FILE }, () => {
      const { spec } = require('./game-dbm2-spec.js');
      planted = [];
      const res = T.check(FILE, spec, R => { register(R); PLANTS[name](R); }, { hook: addTeb, only: [top] });
      assert.ok(res[top] && res[top].calls === 1 && res[top].ok === 0, JSON.stringify(res[top]));
      // the plant fired, on a value not 0 on save 222 (fog: see PLANTS)
      assert.ok(planted.length > 0, 'plant did not fire');
      if (planted[0] !== 'open' && planted[0] !== 'fog') assert.ok(planted.every(v => v !== 0), JSON.stringify(planted));
      // a difference, not a port missing
      assert.ok(!/not ported|nported/.test(JSON.stringify(res[top].bad)), JSON.stringify(res[top].bad));
    });
  }
}
