// P7-Q4: look for an input that tells a surviving mutant of
// src/core/quick-result.js from the unmutated port, for new cases.
//
//   node tools/match-oracle/quick_hunt.js --only N[,N...] [--tries K] [--seed S]
//        [--out copy/quick-mut/hunt.json] [--want K]
//
// For each mutant: start from a case of copy/quick-fx that reaches the
// mutated position (copy/quick-mut/cov.json.gz, quick_mutcov.js), change a
// few inputs (player, team and record fields the quick code reads, values
// near the literals of the mutated line), place some of the call's draws on
// chosen values (the MATCH RANDOM cells written with the tempered value
// that gives the draw, as groups_p7q.py place does), and run the unmutated
// port and the mutant from that state. An input on which they leave
// different memory or return different values is written out as a case
// input: base, stage, entry point, this, arguments and the writes.
// tools/match-oracle/groups_p7q.py hunt then runs those inputs in the
// original (Unicorn) and makes them a case group; the mutant is killed only
// when that case, compared on the mutant (quick_mutate.js), differs.
//
// The search runs both ports in this process. random.js is compiled with
// one added line that reports each draw (state address, bound) to this
// tool; the file on disk is not changed.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ROOT = path.resolve(__dirname, '../..');
const QM = require('./quick_mutate.js');
const MW = require(path.join(ROOT, 'src/io/match-world.js'));
const QB = require(path.join(ROOT, 'src/io/quick-run.js'));

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const ONLY = opt('--only', '').split(',').filter(Boolean).map(Number);
const TRIES = Number(opt('--tries', 4000));
const WANT = Number(opt('--want', 2));
const OUT = opt('--out', path.join(ROOT, 'copy/quick-mut/hunt.json'));
// P7-Q5: --pool g#ci[,g#ci...] the seed cases (instead of every case that
// reaches the position); --no-perturb only places draws; --fix o:v[:w],...
// writes v (width w bytes, default 4) at +o of every player of both teams
// before the search (the case's own writes first)
const POOL = opt('--pool', null);
const NOPERT = argv.includes('--no-perturb');
// --place-line L: place only the draws made at line L of quick-result.js
// (every one of them, on each try)
const PLACE_LINE = opt('--place-line', null);
// --tscan o:lo:hi,... a random dword in [lo, hi] at +o of both teams on each try
const TSCAN = (opt('--tscan', '') || '').split(',').filter(Boolean).map(x => x.split(':').map(Number));
const FIX = (opt('--fix', '') || '').split(',').filter(Boolean).map(x => x.split(':').map(Number));
let seed = Number(opt('--seed', 1)) >>> 0;
const rnd = () => { seed = (Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x9e3779b9) >>> 0; seed ^= seed >>> 13; return (seed >>> 0) / 4294967296; };
const ri = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const pick = xs => xs[Math.floor(rnd() * xs.length)];
const P = x => rnd() < x;

// ---- two module graphs: unmutated and mutant, with the draw report --------------
const MU = QM.mutants();
const TARGET = QM.TARGET;
const RANDOM_JS = path.join(ROOT, 'src/core/random.js');
let override = null;
const comp = Module.prototype._compile;
Module.prototype._compile = function (content, filename) {
  if (filename === RANDOM_JS) {
    const hooked = content.replace('function get(m, st, n) {', 'function get(m, st, n) {\n    if (globalThis.__qdraw) globalThis.__qdraw(m, st, n);');
    if (hooked === content) throw new Error('random.js: get() not found');
    content = hooked;
  }
  return comp.call(this, override !== null && filename === TARGET ? override : content, filename);
};
function graph(text) {
  for (const k of Object.keys(require.cache)) if (k.includes(`${path.sep}src${path.sep}`) && !k.endsWith(`${path.sep}io${path.sep}quick-run.js`) && !k.endsWith(`${path.sep}io${path.sep}match-world.js`)) delete require.cache[k];
  module.children = module.children.filter(c => !c.filename.includes(`${path.sep}src${path.sep}core${path.sep}`) && !c.filename.includes(`${path.sep}src${path.sep}test${path.sep}`));
  override = text;
  const g = require(path.join(ROOT, 'src/test/ports-p7q.js')).PORTS;
  override = null;
  return g;
}

// ---- tempered values (groups_p7q.py _untemper, cell_for) ------------------------------
function untemper(y) {
  const unR = (v, sh) => { let out = v; for (let k = 0; k < Math.floor(32 / sh) + 1; k++) out = (v ^ (out >>> sh)) >>> 0; return out >>> 0; };
  const unL = (v, sh, mask) => { let out = v; for (let k = 0; k < Math.floor(32 / sh) + 1; k++) out = (v ^ ((out << sh) & mask)) >>> 0; return out >>> 0; };
  y = unR(y >>> 0, 18); y = unL(y, 15, 0xefc60000); y = unL(y, 7, 0x9d2c5680); return unR(y, 11);
}
function cellFor(v, n, top) {
  const V = BigInt(v), N = BigInt(n);
  // python: lo = -((-v << 31) // n), floor division
  const floorDiv = (a, b) => { const q = a / b; return (a % b !== 0n && ((a < 0n) !== (b < 0n))) ? q - 1n : q; };
  const lo = -floorDiv(-(V << 31n), N);
  if (!top) return Number(lo < 0x7fffffffn ? lo : 0x7fffffffn);
  const hi = v + 1 < n ? -floorDiv(-((V + 1n) << 31n), N) - 1n : 0x7fffffffn;
  return Number(hi < 0x7fffffffn ? hi : 0x7fffffffn);
}

// ---- inputs -----------------------------------------------------------------------
const P_I32 = [0xb0, 0x344, 0x348, 0x34c, 0x350, 0x850, 0x854, 0xb8c, 0xb90, 0xb94, 0xba0, 0xba4, 0xba8,
  0xbac, 0xbb0, 0xbb4, 0xbb8, 0xbbc, 0xbc0, 0xbc4, 0xbc8, 0xbd0, 0xbdc, 0xbe4, 0xbe8, 0xbec, 0xbf4, 0xc00,
  0xc0c, 0xc10, 0xc14, 0xc3c, 0xc40, 0xc44];
const P_I16 = [0x80c, 0x8a4, 0x804, 0x860, 0x800];
const FLAGS = [0, 1, 2, 4, 6, 8, 0x10, 0x20, 0x30, 0x40, 0x60, 0x48, 0x28, 0x18, 0x880, 0x80, 0x800];
function literals(text) {
  const out = new Set();
  for (const mm of text.replace(/\/\/.*$/, '').matchAll(/(?<![\w.$])(0x[0-9a-fA-F]+|\d+)(?![\w.])/g)) {
    const v = Number(mm[1]);
    if (v < 0x10000) for (const d of [-1, 0, 1]) out.add(v + d);
  }
  return [...out];
}
// the player fields a line reads, with their width: a(0x..), v(0x..) and
// m.i32/u32 (4), m.i16/u16 (2), m.i8/u8 (1) at p + 0x..
function lineFields(text) {
  const out = [];
  for (const mm of text.matchAll(/\b[av]\((0x[0-9a-f]+)\)/g)) out.push([Number(mm[1]), 4]);
  for (const mm of text.matchAll(/m\.([iu])(8|16|32)\(p \+ (0x[0-9a-f]+)\)/g)) out.push([Number(mm[3]), Number(mm[2]) / 8]);
  return out;
}
function perturb(m, mt, fn, ecx, lits, w, lf) {
  const put = (a, bytes) => w.push([a >>> 0, Buffer.from(bytes)]);
  const i32 = (a, v) => { const b = Buffer.alloc(4); b.writeInt32LE(v | 0); put(a, b); };
  const i16 = (a, v) => { const b = Buffer.alloc(2); b.writeInt16LE(((v << 16) >> 16)); put(a, b); };
  const i8 = (a, v) => put(a, [v & 0xff]);
  const val = () => (lits.length && P(0.5) ? pick(lits) : pick([ri(1, 20), ri(-3, 40), ri(0, 200), 10, 15, 20, 0x14]));
  // the players and teams this call reads
  const isMatch = ecx === mt;
  const teams = [];
  const players = [];
  const teamList = t => { const n = Math.min(m.u8(t + 0x528), 0x20); const ps = []; for (let k = 0; k < n; k++) { const p = m.u32(t + 0x4cc + 4 * k); if (p) ps.push(p); } return ps; };
  if (isMatch) { teams.push(m.u32(mt + 0x88), m.u32(mt + 0x8c)); for (const t of teams) players.push(...teamList(t)); }
  else if (['0095e6c0', '00960480', '0095ff40', '00960340', '00960440', '0095d000', '0095cfb0', '0095e5f0'].includes(fn)) {
    teams.push(ecx, m.u32(ecx + 0x28)); players.push(...teamList(ecx));
  } else { teams.push(m.u32(ecx + 0x6c), m.u32(ecx + 0x70)); players.push(ecx); }
  const np = isMatch ? 2 : (players.length > 1 ? ri(1, 4) : 1);
  for (let k = 0; k < np && players.length; k++) {
    const p = pick(players);
    const q = pick([0.1, 0.3, 0.6]);
    for (const o of P_I32) if (P(q * 0.5)) i32(p + o, o === 0x850 || o === 0x854 ? (lits.length && P(0.5) ? pick(lits) : ri(0, 40)) : val());
    for (const o of P_I16) if (P(q * 0.5)) i16(p + o, lits.length && P(0.5) ? pick(lits) : pick([ri(0, 3), ri(0, 200), ri(-300, 600), ri(0, 10000), ri(-1200, 1200)]));
    // the mutated line's own fields, on its literals most of the time
    for (const [o, k] of lf) if (P(0.6)) { const x = lits.length && P(0.8) ? pick(lits) : val(); if (k === 4) i32(p + o, x); else if (k === 2) i16(p + o, x); else i8(p + o, x); }
    if (P(q)) i8(p + 0x7f5, pick([ri(0, 25), 0, 1, ri(-5, 30)]));
    if (P(q * 0.7)) { let f = pick(FLAGS); if (P(0.7)) f |= pick([0x100, 0x200, 0x400, 0x700, 0]); if (P(0.1)) f = ri(0, 0xffff); i16(p + 0x882, f); }
    if (P(q * 0.4)) i8(p + 0x884, (m.u8(p + 0x884) & ~0x60) | pick([0, 0x20, 0x40, 0x60]));
    if (P(q * 0.2)) i8(p + 0x8a6, pick([0, 1, 1, 2]));
    const rr = m.u32(p + 0xc60);
    if (rr && P(q)) for (const o of [0xe, 0xf, 0x12, 0x13, 0x14, 0x19, 0x1d, 0x1f, 0x20, 0x21]) if (P(0.25)) i8(rr + o, pick([0, 0, 1, 2, 3, ri(0, 9), ri(1, 120), lits.length ? pick(lits) : 5]));
  }
  for (const t of teams) {
    if (!t) continue;
    if (P(0.3)) i8(t + 0x4ac, pick([0, 0, 1, 2, 3, ri(0, 9)]));
    if (P(0.3)) i16(t + 0x24, lits.length && P(0.4) ? pick(lits) : pick([ri(0, 10000), ri(1000, 8000)]));
    if (P(0.15)) i8(t + 0x26, pick([0, 1]));
    const tr = m.u32(t + 0x628);
    if (tr && P(0.3)) for (const o of [9, 0x11, 0x12]) if (P(0.5)) i8(tr + o, pick([0, 1, 2, 3, 5, 6, 7, 10, 11, ri(0, 30)]));
  }
  // P7-Q5: a goal byte at or above 0x80 (signed below 0: the i8 compares of
  // 00961290), and reputations whose difference is one of the line's
  // literals (the rep() boundaries of 00961290)
  if (teams.length === 2 && teams[0] && teams[1]) {
    if (P(0.1)) i8(teams[pick([0, 1])] + 0x4ac, ri(0x80, 0xff));
    if (lits.length && P(0.3)) {
      const [a, b] = P(0.5) ? teams : [teams[1], teams[0]];
      const d = pick(lits) * (P(0.3) ? -1 : 1);
      const base = ri(0, 8000);
      i16(b + 0x24, base); i16(a + 0x24, base + d);
    }
  }
  // P7-Q5: a player with +0x882 bit 0 and 0x40 but no 0x700 bits (the
  // `& 0x700` masks of 0095ff40 next to an `& 1` test), with a record +0xe
  if (players.length && P(0.15)) {
    const p = pick(players);
    i16(p + 0x882, (m.u16(p + 0x882) & ~0x7ff) | 0x41 | pick([0, 0x80]));
    const rr = m.u32(p + 0xc60);
    if (rr && P(0.7)) { i8(rr + 0xe, pick([1, 2, 3])); i8(rr + 0xf, pick([0, 0, 1])); }
  }
  if (players.length && P(0.2)) {
    // keeper lines: two or more on the line, so that oneKeeperLine is 0
    for (const p of players.slice().sort(() => rnd() - 0.5).slice(0, ri(1, 3))) {
      i16(p + 0x882, (m.u16(p + 0x882) & ~0x7ff) | 0x40 | pick([0x100, 0x200, 0x400])); i8(p + 0x8a6, 1);
    }
  }
}

// ---- running ----------------------------------------------------------------------
function applyWrites(m, ws) { for (const [a, bs] of ws) for (let k = 0; k < bs.length; k++) m.w8((a + k) >>> 0, bs[k]); }
function caseWrites(c) {
  const out = [];
  if (Buffer.isBuffer(c.writes)) {
    for (let o = 0; o < c.writes.length;) { const a = c.writes.readUInt32LE(o), n = c.writes.readUInt32LE(o + 4); out.push([a, Buffer.from(c.writes.subarray(o + 8, o + 8 + n))]); o += 8 + n; }
  } else for (const [a, hx] of c.writes) out.push([a, Buffer.from(hx, 'hex')]);
  return out;
}
function runOn(b, ws, port, c, draws) {
  QB._internal.restoreBase(b);
  const { m, mt, HEAP } = b;
  applyWrites(m, ws);
  const st = (mt + 0x427b8 + 4) >>> 0;
  globalThis.__qdraw = draws ? ((mm, s, n) => { if (mm === m && (s >>> 0) === st) { const i = m.u32(st + 0x9c0); draws.push([i === 0 ? -1 : i - 1, n | 0, PLACE_LINE !== null && new Error().stack.includes(`quick-result.js:${PLACE_LINE}:`)]); } }) : null;
  let ret, err = null;
  try { ret = QB._internal.withLog(m, mt, () => port(m, c.ecx >>> 0, c.args)); } catch (e) { err = String(e && e.message || e).slice(0, 80); }
  globalThis.__qdraw = null;
  b.dirtyTo = Math.max(b.dirtyTo, m.brk >>> 0);
  const top = Math.max(m.brk >>> 0, b.snap.brk) - HEAP;
  return { err, ret: ret === undefined ? null : ret >>> 0, brk: m.brk >>> 0, heap: Buffer.from(m.bytes.subarray(0, top + 0x10000)),
    image: Buffer.from(m.image.bytes), standin: Buffer.from(m.standin.bytes.subarray(0, Math.max(m.standinLen, b.snap.standinLen) + 0x1000)) };
}
const same = (x, y) => x.err === null && y.err === null ? (x.ret === y.ret && x.brk === y.brk && x.heap.equals(y.heap) && x.image.equals(y.image) && x.standin.equals(y.standin)) : x.err === y.err;

function main() {
  const cov = MW.readDoc(path.join(ROOT, 'copy/quick-mut/cov.json.gz'));
  const has = (b64, n) => !!b64 && ((Buffer.from(b64, 'base64')[n >> 3] >> (n & 7)) & 1) === 1;
  const FX = path.join(ROOT, 'copy/quick-fx');
  const docs = new Map();
  const doc = g => {
    if (!docs.has(g)) { const d = MW.readDoc(path.join(FX, g + '.json.gz')); d.cases = d.cases.map(QB._internal.packCase); docs.set(g, d); }
    return docs.get(g);
  };
  // the seed cases of every mutant asked for: those reaching the position,
  // the cheap direct groups (not the driver's) when there are any
  const pools = new Map();
  for (const n of ONLY) {
    const seeds = [];
    for (const g of Object.keys(cov.fx)) {
      const bits = cov.fx[g];
      for (let ci = 0; ci < bits.length; ci++) if (cov.all.includes(n) || has(bits[ci], n)) seeds.push([g, ci]);
    }
    const direct = seeds.filter(([g]) => !/driver|edges2|neg-team|shoot/.test(g));
    pools.set(n, POOL ? POOL.split(',').map(x => { const [g, ci] = x.split('#'); return [g, Number(ci)]; }) : direct.length ? direct : seeds);
  }
  // their bases built now, by the unmutated source (baseWorld compiles the
  // driver from the module cache, which holds the mutant later)
  for (const pool of pools.values()) for (const [g, ci] of pool) { const c = doc(g).cases[ci]; QB._internal.baseWorld(path.join(ROOT, 'copy/quick'), c.base, c.stage); }
  const U = graph(null);
  const found = fs.existsSync(OUT) && argv.includes('--append') ? JSON.parse(fs.readFileSync(OUT, 'utf8')) : [];
  for (const n of ONLY) {
    const mu = MU[n];
    const lits = literals(QM.lines[mu.line - 1]).concat(literals(mu.text));
    const lf = lineFields(QM.lines[mu.line - 1]);
    const M = graph(QM.lines.map((l, i) => (i + 1 === mu.line ? mu.text : l)).join('\n'));
    const pool = pools.get(n);
    if (!pool.length) { console.log(`${n}\tno case reaches it`); continue; }
    let hits = 0, tries = 0, errs = 0;
    const t0 = Date.now();
    for (; tries < TRIES && hits < WANT; tries++) {
      const [g, ci] = pick(pool);
      const c = doc(g).cases[ci];
      const b = QB._internal.baseWorld(path.join(ROOT, 'copy/quick'), c.base, c.stage);
      QB._internal.restoreBase(b);
      const ws = caseWrites(c);
      applyWrites(b.m, ws);
      const extra = [];
      if (TSCAN.length) {
        for (const t of [b.m.u32(b.mt + 0x88), b.m.u32(b.mt + 0x8c)]) for (const [o, lo, hi] of TSCAN) { const bb = Buffer.alloc(4); bb.writeInt32LE(ri(lo, hi)); extra.push([t + o, bb]); }
        applyWrites(b.m, extra);
      }
      if (FIX.length) {
        const ts = [b.m.u32(b.mt + 0x88), b.m.u32(b.mt + 0x8c)];
        for (const t of ts) for (let k = 0; k < Math.min(b.m.u8(t + 0x528), 0x20); k++) {
          const p = b.m.u32(t + 0x4cc + 4 * k);
          if (!p) continue;
          for (const [o, v, wd] of FIX) { const bb = Buffer.alloc(4); bb.writeInt32LE(v | 0); extra.push([p + o, bb.subarray(0, wd || 4)]); }
        }
        applyWrites(b.m, extra);
      }
      if (!NOPERT && P(0.85)) perturb(b.m, b.mt, c.fn, c.ecx >>> 0, lits, extra, lf);
      // the draws of the unmutated call from here, then some of them placed
      const st = (b.mt + 0x427b8 + 4) >>> 0;
      const idxW = Buffer.alloc(4); idxW.writeUInt32LE(ri(300, 624));
      if (P(0.7)) extra.push([st + 0x9c0, idxW]);
      let w = ws.concat(extra);
      const draws = [];
      runOn(b, w, U[c.fn], c, draws);
      const ok = draws.filter(([cell, k, atLine]) => cell >= 0 && k > 0 && (PLACE_LINE === null || atLine));
      if (ok.length && (PLACE_LINE !== null || P(0.8))) {
        const kk = Math.min(ok.length, pick([1, 2, 3, 5, ok.length]));
        const chosen = PLACE_LINE !== null ? ok : P(0.4) ? ok.slice(0, kk) : ok.slice().sort(() => rnd() - 0.5).slice(0, kk);
        for (const [cell, k] of chosen) {
          const inLits = lits.filter(x => x >= 0 && x < k);
          // --place-line: the line's literals when they are draw values
          const cands = PLACE_LINE !== null && inLits.length && P(0.8) ? inLits : [0, 1, k - 1, k - 2, ri(0, k - 1)].concat(inLits);
          const v = Math.max(0, Math.min(k - 1, pick(cands)));
          const bb = Buffer.alloc(4); bb.writeUInt32LE(untemper(cellFor(v, k, P(0.5))));
          w = w.concat([[st + 4 * cell, bb]]);
        }
      }
      const x = runOn(b, w, U[c.fn], c, null);
      if (x.err) { errs++; continue; }
      const y = runOn(b, w, M[c.fn], c, null);
      if (!same(x, y)) {
        hits++;
        found.push({ n, base: c.base, stage: c.stage, fn: c.fn, ecx: c.ecx >>> 0, args: c.args, from: `${g}#${ci}`,
          writes: w.map(([a, bs]) => [a >>> 0, bs.toString('hex')]) });
      }
    }
    console.log(`${n}\t${mu.line}\t${mu.op}\t${hits ? 'found ' + hits : 'none'}\t${tries} tries\t${errs} port errors\t${Date.now() - t0}ms`);
    fs.writeFileSync(OUT, JSON.stringify(found));
  }
}
main();
