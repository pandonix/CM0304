// Tick shadow worker (P3-T1): the JS side of tools/match-oracle/tick_shadow.py.
//
// tick_shadow.py replays a real match in Unicorn and, at the match loop's
// head (008e3142), runs one tick of MATCH::simulate (008e3100) in a
// checker machine from the paused state. The stream it sends here is the
// one src/io/shadow-run.js reads (frames I/P/D/C/E, the check header with
// fn 008e3100 and the call's five stack words), and the comparison is that
// worker's own: the module is loaded from its source unchanged, so the
// paged memory, the return and heap-end checks, the untracked-read rule and
// the history-padding masks are the shadow's.
//
// One rule is added at load time, in this file only: the whole tick moves
// every person of the match through the path code, so simulate's history
// padding is masked as MATCH_ALL_PADDED_FNS masks it (each team's own list,
// squad, bench and physio, MATCH +0x70..+0x84). This is the rule
// shadow-run.js would need if 008e3100 ever became a per-call check there.
//
// 008e3100 is registered in PORTS only with CM_SIM_TICK=1
// (src/test/ports-p3sim2.js); this worker sets it before loading.
//
//   node tools/match-oracle/tick-run.js <out dir>        (stdin: the stream; stdout: JSON lines)
//   node tools/match-oracle/tick-run.js --repro <file>   (rerun one dumped tick)
//   node tools/match-oracle/tick-run.js --diff <file> [n] (its differing byte runs, named)
'use strict';
process.env.CM_SIM_TICK = '1';
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');

const ROOT = path.resolve(__dirname, '../..');
const SHADOW_RUN = path.join(ROOT, 'src', 'io', 'shadow-run.js');
const SIM_RULE = "\nMATCH_ALL_PADDED_FNS.add('008e3100');\nmodule.exports.historyPadding = historyPadding;\n";

function loadShadowRun() {
  const src = fs.readFileSync(SHADOW_RUN, 'utf8');
  const mod = new Module(SHADOW_RUN, module);
  mod.filename = SHADOW_RUN;
  mod.paths = Module._nodeModulePaths(path.dirname(SHADOW_RUN));
  mod._compile(src + SIM_RULE, SHADOW_RUN);
  return mod.exports;
}
const SR = loadShadowRun();

// Worker with one result line per checked tick (the shadow worker reports
// only mismatches and the first "not ported" of each kind).
class TickWorker extends SR.Worker {
  check(h, runs) {
    const before = { ...this.stats };
    let lastMsg = null;
    const emit = this.emit;
    this.emit = o => {
      if (o.type === 'uncovered') lastMsg = o.detail;
      // a dumped tick keeps the tactic library model, for --repro
      if (o.type === 'mismatch' && o.repro && this.rawLibrary) {
        const d = JSON.parse(fs.readFileSync(o.repro, 'utf8'));
        d.tactic_library = this.rawLibrary;
        fs.writeFileSync(o.repro, JSON.stringify(d));
      }
      emit.call(this, o);
    };
    try {
      super.check(h, runs);
    } finally {
      this.emit = emit;
    }
    const st = this.stats;
    const result = st.mismatches > before.mismatches ? 'mismatch' : st.uncovered > before.uncovered ? 'uncovered' : 'ok';
    const o = { type: 'tick', id: h.id, tick: h.tick, result };
    if (result === 'uncovered') o.detail = lastMsg || 'not ported';
    this.emit(o);
  }
}

function serveWith(outDir) {
  // shadow-run.js serve() builds its own Worker; the frame loop is small
  // enough to repeat with the TickWorker.
  if (outDir) fs.mkdirSync(outDir, { recursive: true });
  const w = new TickWorker(outDir);
  const TL = require(path.join(ROOT, 'src', 'core', 'tactic-library.js'));
  const PAGE = 4096;
  let buf = Buffer.alloc(0);
  const chunk = Buffer.alloc(1 << 20);
  for (;;) {
    let n;
    try { n = fs.readSync(0, chunk, 0, chunk.length, null); } catch (e) {
      if (e.code === 'EAGAIN') continue;
      if (e.code === 'EOF') n = 0; else throw e;
    }
    if (n === 0) break;
    buf = buf.length ? Buffer.concat([buf, chunk.subarray(0, n)]) : Buffer.from(chunk.subarray(0, n));
    let off = 0;
    while (buf.length - off >= 5) {
      const len = buf.readUInt32LE(off);
      if (buf.length - off - 4 < len) break;
      const type = String.fromCharCode(buf[off + 4]);
      const body = buf.subarray(off + 5, off + 4 + len);
      off += 4 + len;
      if (type === 'P') {
        w.cache.set(body.readUInt32LE(0), Uint8Array.from(body.subarray(4, 4 + PAGE)));
      } else if (type === 'D') {
        const pg = w.page(body.readUInt32LE(0));
        let o = 4;
        while (o < body.length) {
          const at = body.readUInt16LE(o), n2 = body.readUInt16LE(o + 2);
          pg.set(body.subarray(o + 4, o + 4 + n2), at);
          o += 4 + n2;
        }
      } else if (type === 'C') {
        const hl = body.readUInt32LE(0);
        const h = JSON.parse(body.subarray(4, 4 + hl).toString('utf8'));
        const runs = [];
        let o = 4 + hl;
        while (o < body.length) {
          const a = body.readUInt32LE(o), n2 = body.readUInt32LE(o + 4);
          runs.push([a, Uint8Array.from(body.subarray(o + 8, o + 8 + n2))]);
          o += 8 + n2;
        }
        w.check(h, runs);
      } else if (type === 'I') {
        const o = JSON.parse(body.toString('utf8'));
        w.match = (o.match || 0) >>> 0;
        if (o.max_dumps !== undefined) w.maxDumps = o.max_dumps;
        if (o.tactic_library) { w.tacticLibrary = TL.replayWorld(o.tactic_library); w.rawLibrary = o.tactic_library; }
        w.emit({ type: 'ready', sim: !!require(path.join(ROOT, 'src', 'test', 'ports.js')).PORTS['008e3100'] });
      } else if (type === 'E') {
        w.emit({ type: 'summary', ...w.stats });
        return;
      } else {
        throw new Error('bad frame type ' + type);
      }
    }
    buf = buf.subarray(off);
  }
  w.emit({ type: 'summary', ...w.stats, eof: true });
}

function repro(file) {
  const d = JSON.parse(fs.readFileSync(file, 'utf8'));
  const w = new TickWorker(null);
  w.match = d.match;
  if (d.tactic_library) {
    const TL = require(path.join(ROOT, 'src', 'core', 'tactic-library.js'));
    w.tacticLibrary = TL.replayWorld(d.tactic_library);
  }
  for (const [p, b64] of Object.entries(d.pages)) w.cache.set(Number(p), new Uint8Array(Buffer.from(b64, 'base64')));
  w.emit = o => console.log(JSON.stringify(o, null, 1));
  w.check(d.header, d.runs.map(([a, hx]) => [a, new Uint8Array(Buffer.from(hx, 'hex'))]));
  console.log(w.stats.mismatches ? 'MISMATCH' : w.stats.uncovered ? 'NOT PORTED' : 'OK');
  process.exitCode = w.stats.mismatches ? 1 : 0;
}

// --diff: rerun a dumped tick and list every differing byte run, named by
// the object it falls in (MATCH, a team, a person of the match, the ball),
// with the port's and the original's bytes.
function diff(file, limit = 60) {
  const d = JSON.parse(fs.readFileSync(file, 'utf8'));
  const h = d.header;
  const PAGE = 4096;
  const base = new Map(Object.entries(d.pages).map(([p, b]) => [Number(p), new Uint8Array(Buffer.from(b, 'base64'))]));
  const m = new SR.PagedMem(base, h.brk, h.sizes || []);
  if (d.tactic_library) m.tacticLibrary = require(path.join(ROOT, 'src', 'core', 'tactic-library.js')).replayWorld(d.tactic_library);
  const START = require(path.join(ROOT, 'src', 'core', 'start.js'));
  const match = (h.match || d.match) >>> 0;
  m.hooks.randLog = v => START.stepArrayAppend(m, m.u32(match + 0x427a8), v);
  const { PORTS } = require(path.join(ROOT, 'src', 'test', 'ports.js'));
  let got, err = null;
  try { got = PORTS[h.fn](m, h.ecx, h.args); } catch (e) { err = e; }
  const expected = new Map();
  for (const [a, hx] of d.runs) {
    const b = Buffer.from(hx, 'hex');
    for (let k = 0; k < b.length; k++) {
      const p = (a + k) >>> 12;
      if (!expected.has(p)) expected.set(p, Uint8Array.from(base.get(p) || new Uint8Array(PAGE)));
      expected.get(p)[(a + k) & 0xfff] = b[k];
    }
  }
  const padded = SR.historyPadding(h, base);
  // objects to name addresses by
  const rd = a => { const pg = base.get(a >>> 12); if (!pg) return 0; const o = a & 0xfff; return (pg[o] | pg[o + 1] << 8 | pg[o + 2] << 16 | pg[o + 3] << 24) >>> 0; };
  const objs = [[match, 0xa1000, 'MATCH'], [rd(match + 0x68), 0x4000, 'ball']];
  for (const [o, side] of [[0x88, 'home'], [0x8c, 'away']]) {
    const t = rd(match + o);
    if (!t) continue;
    objs.push([t, 0x700, `team ${side}`]);
    const n = Math.min(rd(t + 0x568), 64);
    for (let i = 0; i < n; i++) { const q = rd(t + 0x534 + 4 * i); if (q) objs.push([q, 0xc00, `${side} squad ${i}`]); }
    for (let i = 0; i < 0x20; i++) { const q = rd(t + 0x44c + 4 * i); if (q && !objs.some(x => x[0] === q)) objs.push([q, 0xc00, `${side} list44c ${i}`]); }
  }
  for (const o of [0x70, 0x74, 0x78, 0x7c, 0x80, 0x84, 0x90]) { const q = rd(match + o); if (q) objs.push([q, 0xc00, `MATCH+${o.toString(16)} object`]); }
  const name = a => {
    for (const [b, n, nm] of objs) if (a >= b && a < b + n) return `${nm}+0x${(a - b).toString(16)}`;
    return '';
  };
  const [xlo, xhi] = h.excl || [0, 0];
  const pages = new Set([...m.dirty.keys(), ...expected.keys()]);
  const runs = [];
  for (const p of [...pages].sort((a, b) => a - b)) {
    const g = m.dirty.get(p) || base.get(p), w = expected.get(p) || base.get(p);
    if (!g || !w) { runs.push({ addr: hex(p * PAGE), note: 'untracked page' }); continue; }
    for (let i = 0; i < PAGE; i++) {
      const a = p * PAGE + i;
      if (g[i] === w[i] || (a >= xlo && a < xhi) || padded(a)) continue;
      const last = runs[runs.length - 1];
      if (last && last.end === a) { last.end++; last.port += g[i].toString(16).padStart(2, '0'); last.orig += w[i].toString(16).padStart(2, '0'); }
      else runs.push({ addr: hex(a), end: a + 1, at: name(a), port: g[i].toString(16).padStart(2, '0'), orig: w[i].toString(16).padStart(2, '0') });
    }
  }
  console.log(JSON.stringify({ tick: h.tick, clock: h.clock, error: err ? String(err.stack || err).split('\n').slice(0, 6) : null,
    ret: { port: got, original: h.eax | 0 }, heapEnd: { port: hex(m.brk), original: hex(h.brk_after) }, runs: runs.length }));
  for (const r of runs.slice(0, limit)) { delete r.end; console.log(JSON.stringify(r)); }
}
const hex = n => '0x' + (n >>> 0).toString(16).padStart(8, '0');

if (require.main === module) {
  if (process.argv[2] === '--diff') diff(process.argv[3], Number(process.argv[4] || 60));
  else if (process.argv[2] === '--repro') repro(process.argv[3]);
  else serveWith(process.argv[2] || null);
}

module.exports = { TickWorker, historyPadding: SR.historyPadding };
