#!/usr/bin/env node
// W2c: how far do our ports get by themselves? Loads record 0 of a recording
// (w2a_steps.py --l0-only, GAME running) and makes main-loop passes on our
// own results, past the end of the recording, with nothing to compare with.
// It answers "where does it stop", not "is it right": w2b_chain.js does that.
//
// --stub: a function nobody ported is replaced by one that returns 0, the day
// is run again from its start and the run goes on. From the first stub on the
// state is NOT the original's; the list of stops is for planning only.
//
// --cp DIR: after every day the state between two passes is written to
// DIR/day-DAY-YEAR.cmgs (a full record; the whole stack; meta: pass counted from
// the recording's start, the loop's esp), the newest and every --keep'th
// (default 5) are kept. --from FILE starts from such a file in place of
// record 0. --at: the states before these
// passes too (DIR/pPASS.cmgs), as for the pass a run stops in. tools/game-oracle/w2c_seed.py lets the original run from one.
//
// --autosave-off DAY-YEAR: an input from outside, at the start of that day,
// before its file is written: the player's autosave option (GAME+0x167) set to
// never, as its setter 00436c20 does it (with 00436750: no date +0xac, +0xae;
// the registry is outside the game's memory). The save writer 0043cda0 is not
// ported (decision G4). The file's meta says so (outside: [address, before,
// after]), and w2c_seed.py lets the original's day before have the same input.
// --run-on DAY-YEAR:DAY-YEAR: at the start of the first day the date that the
// main loop runs to (Game +0xe8) becomes the second: a new game without a
// manager was told to run for a year, then the loop ends and the screens would
// ask how to go on. An outside input too.
//
// usage (heavy: heavy.sh):
//   node tools/game-oracle/w2c_forward.js --save NAME --steps-dir DIR --out FILE
//        [--src DIR] [--to DAY-YEAR] [--minutes N] [--stub] [--scout]
//        [--cp DIR] [--keep N] [--from FILE] [--at PASS,...] [--hits FILE] [--autosave-off DAY-YEAR]
//        [--run-on DAY-YEAR:DAY-YEAR] [--new HITSFILE,...]   (with --hits and --cp: the state before each pass that first runs a branch not in
//        these files; w2c_walk.js uses it)
'use strict';
const fs = require('fs');
const path = require('path');
const W1S = require('./w1s_steps.js');
const W2S = require('./w2s_steps.js');

const ROOT = path.join(__dirname, '..', '..');
const PROCESS_LIST = 0x00eee4fc, KERNEL_DELIVER = 0x009984b0;
const STUBS = new Set([0x00401870]);
const UI = new Set([1, 2]);               // as in w2b_chain.js
const DAY = 0x00d54f9c, YEAR = 0x00d54f9e, PERIOD = 0x00d54fa0;

function forward(opt) {
  const SRC = opt.src || path.join(ROOT, 'src');
  const T = require(path.join(SRC, 'test', 'game-trace.js'));
  const GS = require(path.join(SRC, 'game', 'game-state.js'));
  const { regAll } = W1S.legSetups(SRC);
  const extra = W2S.gamePorts(SRC);
  const dir = path.join(opt.stepsDir, opt.save);
  const { result, records } = GS.stepIndex(dir);
  const st = GS.emptyState();
  GS.applyRecord(st, GS.decode(new Uint8Array(fs.readFileSync(opt.from || path.join(dir, records[0].file)))));
  const game = result.game || records[0].game;
  const top = (records.find(r => r.kind === 'pre' && r.level === 0).esp - 4) >>> 0;
  const pass0 = opt.from ? st.meta.pass : 0;
  const stubs = new Map();                // address -> times called
  let R, procs;
  // --scout: a call that meets something not ported returns 0 and the day goes
  // on, so one run lists what comes next (its state is not the original's)
  const seen = new Map();
  const scout = () => {
    const wrap = name => {
      const f = R[name];
      R[name] = function (a, b, ...x) {
        const sp = R.sp, regs = R.regs;
        try { return f.call(R, a, b, ...x); } catch (e) {
          const msg = String(e && e.message || e).slice(0, 160);
          R.sp = sp; R.regs = regs;
          const k = seen.get(msg);
          if (k) k.times++;
          else {
            const row = { date: [R.m.u16(DAY), R.m.u16(YEAR), R.m.u8(PERIOD)].join('-'), pass: pass + 1, error: msg, times: 1,
              at: (String(e && e.stack).match(/src\/(?:game|core)\/[^)\s]*/g) || []).slice(0, 4) };
            seen.set(msg, row);
            stops.push(row);
            console.log('scout', JSON.stringify(row));
          }
          return 0;
        }
      };
    };
    wrap('call'); wrap('vcall');
  };
  const load = (s, stack) => {
    R = T.runtimeAt(s, top, undefined, true);
    const teb = s.regions.teb;
    if (teb && teb.len) R.m.addSegment(teb.lo, teb.buf.slice(0, teb.len));
    if (stack) for (const g of R.m.segments) if (g.base === stack.base) g.bytes.set(stack.bytes);
    regAll(R);
    for (const [a, f] of Object.entries(extra)) if (!R.ports.has(Number(a))) R.ports.set(Number(a), f);
    for (const a of stubs.keys()) R.ports.set(a, () => { stubs.set(a, stubs.get(a) + 1); return 0; });
    if (opt.scout) scout();
    const pl = R.m.u32(PROCESS_LIST), n = R.m.u32(pl + 8);
    procs = [];
    for (let k = 0; k < n; k++) {
      const p = R.m.u32(R.m.u32(pl + 4) + 4 * k);
      if (!p || UI.has(k)) continue;
      const f = k ? R.m.u32(R.m.u32(p) + 0xc) : KERNEL_DELIVER;
      if (!STUBS.has(f)) procs.push([f, k ? p : (p - 0x1c) >>> 0]);
    }
  };
  const keep = () => {                    // the state between two passes, for another try of the day
    const s = GS.stateOf(R.m, R.env, st);
    const g = R.m.segments.find(x => x.base > st.regions.stack.lo && x.base < top && x.base + x.bytes.length > top) ||
      R.m.segments.find(x => x.base <= top && x.base + x.bytes.length > top);
    return { s, stack: { base: g.base, bytes: g.bytes.slice() }, pass, date: date() };
  };
  const date = () => [R.m.u16(DAY), R.m.u16(YEAR), R.m.u8(PERIOD)];
  const days = [], stops = [];
  let pass = pass0, t0 = Date.now(), end = null;
  const out = () => {
    const r = { save: opt.save, from: opt.from ? st.meta.date : records[0].date, to: date(), passes: pass, seconds: Math.round((Date.now() - t0) / 1000), end,
      stops, stubs: [...stubs].map(([a, n]) => [a.toString(16).padStart(8, '0'), n]), days };
    fs.writeFileSync(opt.out, JSON.stringify(r, null, 1));
    if (opt.hits) fs.writeFileSync(opt.hits, JSON.stringify(first));
    return r;
  };
  // --autosave-off
  let outside = null;
  const put = (what, bytes) => {
    outside = outside || [];
    for (const [o, v] of bytes) {
      const a = (game + o) >>> 0, was = R.m.u8(a);
      if (was !== v) outside.push([a, was, v]);
      R.m.w8(a, v);
    }
    console.log('outside: ' + what, JSON.stringify({ day: date().join('-'), next: pass + 1, bytes: outside.map(x => x.map(y => y.toString(16)).join(' ')) }));
  };
  const autosaveOff = () => put('autosave off', [[0x167, 0], [0xac, 0], [0xad, 0], [0xae, 0x6c], [0xaf, 0x07]]);
  // the date the loop runs to (+0xe8 the day, +0xea the year)
  const runTo = ([d, y]) => put('run on', [[0xe8, d & 0xff], [0xe9, d >> 8], [0xea, y & 0xff], [0xeb, y >> 8]]);
  // the state between two passes as a file (see --cp, --at)
  const written = [];
  const checkpoint = at => {
    const s = GS.stateOf(R.m, R.env, st), base = st.regions.stack;
    const all = { lo: base.lo, buf: base.buf.slice(0, base.len), len: base.len };
    for (const x of R.m.segments) if (x.base >= all.lo && x.base + x.bytes.length <= all.lo + all.len) all.buf.set(x.bytes, x.base - all.lo);
    s.regions.stack = all;
    const [d, y] = date(), f = path.join(opt.cp, at ? `p${at}.cmgs` : `day-${String(d).padStart(3, '0')}-${y}.cmgs`);
    fs.mkdirSync(opt.cp, { recursive: true });
    fs.writeFileSync(f + '.part', GS.encodeFull(s, Object.assign({ pass, date: date(), top, game }, !at && outside && { outside })));
    // a day written before: the same again, or its check no longer holds
    if (fs.existsSync(f) && !fs.readFileSync(f).equals(fs.readFileSync(f + '.part'))) console.log('changed', path.basename(f));
    fs.renameSync(f + '.part', f);
    if (at) return;
    const last = written[written.length - 1];
    if (last && last.d % (opt.keep || 5)) fs.unlinkSync(last.f);
    written.push({ f, d });
  };
  // --hits: the first pass every branch label (a module's HIT) is seen in
  const marks = [], first = {};
  if (opt.hits) {
    for (const f of fs.readdirSync(path.join(SRC, 'game'))) {
      let M;
      try { M = require(path.join(SRC, 'game', f)); } catch (e) { continue; }
      if (M && M.HIT instanceof Set) { marks.push([f, M.HIT]); first[f] = {}; }
    }
  }
  // --new FILE,...: hits files of what the original has confirmed. The state
  // before a pass that is the first to run any other branch goes to --cp as
  // p<pass>.cmgs, so that the pass can be recorded and compared
  const known = {};
  for (const x of opt.known || []) {
    const j = JSON.parse(fs.readFileSync(x, 'utf8'));
    for (const f in j) for (const k in j[f]) (known[f] = known[f] || new Set()).add(k);
  }
  const labels = () => {
    let fresh = 0;
    for (const [f, H] of marks) {
      for (const k of H) if (!(k in first[f])) { first[f][k] = pass; if (opt.known && !(known[f] && known[f].has(k))) fresh++; }
      H.clear();
    }
    return fresh;
  };
  const before = p => {                   // the kept state before the pass just made
    const s = p.s, base = s.regions.stack;
    const all = { lo: base.lo, buf: base.buf.slice(0, base.len), len: base.len };
    for (const x of R.m.segments) if (x.base >= all.lo && x.base + x.bytes.length <= all.lo + all.len) all.buf.set(x.base === p.stack.base ? p.stack.bytes : x.bytes, x.base - all.lo);
    s.regions.stack = all;
    fs.mkdirSync(opt.cp, { recursive: true });
    fs.writeFileSync(path.join(opt.cp, `p${p.pass + 1}.cmgs`), GS.encodeFull(s, { pass: p.pass, date: p.date, top, game }));
    s.regions.stack = base;
  };
  load(st);
  let prev = null, cp = keep(), dayT = Date.now(), dayP = 0;
  while (!end) {
    const was = date();
    if (opt.cp) prev = keep();
    try {
      for (const [f, p] of procs) {
        R.regs = W1S.seedRegs({ regs: { ebx: 0, esi: 0, edi: 0, ebp: 0 } }, {}) || R.regs;
        const s = R.call(f, p, 0, 0, 0, 0, 0, 0) | 0;
        if (f !== KERNEL_DELIVER && s > 0 && s < 3) { end = `status ${s}`; break; }
      }
      pass++; dayP++;
      if (opt.hits && labels() && opt.known && opt.cp) before(prev);
      if (opt.at && opt.at.has(pass + 1)) checkpoint(pass + 1);
    } catch (e) {
      const msg = String(e && e.message || e), m = /^0x([0-9a-f]{8}) not ported$/.exec(msg), a = m && parseInt(m[1], 16);
      const row = { date: was.join('-'), pass: pass + 1, error: msg.slice(0, 200), at: (String(e && e.stack).match(/src\/(?:game|core)\/[^)\s]*/g) || []).slice(0, 4) };
      stops.push(row);
      console.log('stop', JSON.stringify(row));
      if (!opt.stub || !m || stubs.has(a) || R.ports.has(a)) {
        end = 'stopped';
        out();
        if (prev) { load(prev.s, prev.stack); pass = prev.pass; checkpoint(pass + 1); }     // the state before that pass
        break;
      }
      stubs.set(a, 0);
      pass = cp.pass; dayP = 0; dayT = Date.now();
      load(cp.s, cp.stack);
      continue;
    }
    const now = date();
    if (now[0] !== was[0] || now[1] !== was[1]) {
      const row = { day: was.slice(0, 2).join('-'), passes: dayP, ms: Date.now() - dayT, brk: R.m.brk, live: R.m.arena.live };
      days.push(row);
      console.log(`${row.day} ${row.passes} passes ${row.ms} ms brk ${row.brk.toString(16)}`);
      if (opt.autosaveOff && now[0] === opt.autosaveOff[0] && now[1] === opt.autosaveOff[1]) autosaveOff();
      if (opt.runOn && now[0] === opt.runOn[0] && now[1] === opt.runOn[1]) runTo(opt.runOn.slice(2));
      cp = keep();
      if (opt.cp) checkpoint();
      outside = null;
      load(cp.s, cp.stack);               // room for the heap to grow, as at the start
      dayT = Date.now(); dayP = 0;
      out();
      if (opt.to && (now[1] > opt.to[1] || (now[1] === opt.to[1] && now[0] >= opt.to[0]))) end = 'reached';
    }
    if (!R.m.u8(game + 0xe0)) end = end || 'running flag cleared';
    if (opt.minutes && Date.now() - t0 > opt.minutes * 60000) end = end || 'minutes';
  }
  return out();
}

module.exports = { forward };
if (require.main === module) {
  const a = process.argv.slice(2), opt = {};
  for (let i = 0; i < a.length; i++) {
    if (a[i] === '--save') opt.save = a[++i];
    else if (a[i] === '--steps-dir') opt.stepsDir = path.resolve(a[++i]);
    else if (a[i] === '--src') opt.src = path.resolve(a[++i]);
    else if (a[i] === '--out') opt.out = path.resolve(a[++i]);
    else if (a[i] === '--to') opt.to = a[++i].split('-').map(Number);
    else if (a[i] === '--minutes') opt.minutes = Number(a[++i]);
    else if (a[i] === '--stub') opt.stub = true;
    else if (a[i] === '--hits') opt.hits = path.resolve(a[++i]);
    else if (a[i] === '--at') opt.at = new Set(a[++i].split(',').map(Number));
    else if (a[i] === '--scout') opt.scout = true;
    else if (a[i] === '--new') opt.known = a[++i].split(',').map(x => path.resolve(x));
    else if (a[i] === '--cp') opt.cp = path.resolve(a[++i]);
    else if (a[i] === '--keep') opt.keep = Number(a[++i]);
    else if (a[i] === '--autosave-off') opt.autosaveOff = a[++i].split('-').map(Number);
    else if (a[i] === '--run-on') opt.runOn = a[++i].split(/[-:]/).map(Number);
    else if (a[i] === '--from') opt.from = path.resolve(a[++i]);
    else throw new Error('unknown argument ' + a[i]);
  }
  const r = forward(opt);
  console.log(`# ${r.save}: ${r.from.join('-')} to ${r.to.join('-')}, ${r.passes} passes in ${r.seconds}s, ${r.end}, ${r.stops.length} stops`);
}
