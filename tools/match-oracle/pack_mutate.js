// P7-W: whole-file mutation of src/core/pack.js, each kill with its case.
//
//   node tools/match-oracle/pack_mutate.js [--only N[,M..]] [--from N] [--list] [--lines a-b] [--fixtures prefix]
//
// The source is read once at start (a frozen copy in memory; the file on
// disk is never changed) and each mutant is compiled in its place. A mutant
// is run against, in this order, stopping at the first that fails:
//   fixture cases  copy/fixtures/match/<prefix>*.json (default m7-pack-),
//                  replayed as oracle.test.js does (memory and return value)
//   archives       the port's unpack + this pack against real and composed
//                  archives (pack_roundtrip.js; a sample across the saves)
// Printed: one line per mutant, "killed <case>" (group#case or archive),
// "alive", "timeout" or "error <message>" (a mutant that throws while
// loading counts as killed by the first case). --only N runs mutant N
// alone (for re-running a kill in a fresh process).
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const Module = require('node:module');
const ROOT = path.resolve(__dirname, '../..');
const SRC = path.join(ROOT, 'src');
const TARGET = path.join(SRC, 'core/pack.js');
const DIR = path.join(ROOT, 'copy/fixtures/match');
const PAGE = 4096;

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const only = opt('--only', null);
const [L0, L1] = (opt('--lines', '1-100000')).split('-').map(Number);
const prefix = opt('--fixtures', 'm7-pack-');

const original = fs.readFileSync(TARGET, 'utf8');
const lines = original.split('\n');
let override = null;
const comp = Module.prototype._compile;
Module.prototype._compile = function (content, filename) {
  return comp.call(this, override !== null && filename === TARGET ? override : content, filename);
};
function fresh() {
  for (const k of Object.keys(require.cache)) if (k.startsWith(SRC) || k.includes('pack_roundtrip')) delete require.cache[k];
  return { PORTS: require(path.join(SRC, 'test/ports.js')).PORTS, Mem: require(path.join(SRC, 'core/mem.js')).Mem,
    RT: require(path.join(__dirname, 'pack_roundtrip.js')), CP: require(path.join(SRC, 'core/pack.js')) };
}

// fixtures
const image = new Map();
const docs = fs.existsSync(DIR) ? fs.readdirSync(DIR).filter(f => f.startsWith(prefix) && f.endsWith('.json')).sort().map(f => {
  const doc = JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8'));
  doc.name = f.slice(0, -5);
  doc.worldBytes = zlib.gunzipSync(Buffer.from(doc.world, 'base64'));
  if (!image.has(doc.image_file)) image.set(doc.image_file, new Uint8Array(fs.readFileSync(path.join(DIR, doc.image_file))));
  const img = image.get(doc.image_file).slice();
  for (const [a, hx] of doc.image_changes || []) img.set(Buffer.from(hx, 'hex'), a - doc.image_base);
  doc.img = img;
  return doc;
}) : [];
// archives: every 40th of each save, and the composed ones
const archives = [];
for (const d of fs.readdirSync(path.join(ROOT, 'copy/replay'))) {
  const md = path.join(ROOT, 'copy/replay', d, 'members');
  if (d.includes('@') || !fs.existsSync(md)) continue;
  fs.readdirSync(md).filter(f => /^match_\d+\.pkm$/.test(f)).sort().forEach((f, k) => { if (k % 40 === 0) archives.push(path.join(md, f)); });
}
const nm = path.join(ROOT, 'copy/new-matches');
if (fs.existsSync(nm)) for (const d of fs.readdirSync(nm)) {
  const f = path.join(nm, d, `match_${900000 + Number(d.slice(4))}.pkm`);
  if (/^new-\d+$/.test(d) && fs.existsSync(f)) archives.push(f);
}
const archiveBytes = archives.map(f => new Uint8Array(fs.readFileSync(f)));

class Killed extends Error {}

function runFixtures(PORTS, Mem, killers) {
  const pageView = (m, p) => { const s = m.seg(p * PAGE, PAGE); const o = p * PAGE - s.base; return s.bytes.subarray(o, o + PAGE); };
  const keys = [];
  docs.forEach((d, di) => d.cases.forEach((_, ci) => keys.push([di, ci])));
  const order = killers.concat(keys.filter(([di, ci]) => !killers.some(k => k[0] === di && k[1] === ci)));
  const envs = new Map();
  for (const [di, ci] of order) {
    const doc = docs[di];
    let e = envs.get(di);
    if (!e) {
      class TM extends Mem {
        constructor(b, s) { super(b, s); this.dirty = new Set(); }
        mark(a, n) { this.dirty.add((a >>> 0) >>> 12); this.dirty.add(((a >>> 0) + n - 1) >>> 12); }
        w8(a, v) { this.mark(a, 1); super.w8(a, v); }
        w16(a, v) { this.mark(a, 2); super.w16(a, v); }
        w32(a, v) { this.mark(a, 4); super.w32(a, v); }
      }
      const m = new TM(doc.heap_base, doc.heap_size);
      m.bytes.set(doc.worldBytes);
      const img = m.addSegment(doc.image_base, doc.img.slice());
      const reference = p => {
        const a = p * PAGE;
        if (a >= m.heap.base && a < m.heap.end) {
          const o = a - m.heap.base, out = new Uint8Array(PAGE);
          out.set(doc.worldBytes.subarray(o, Math.min(o + PAGE, doc.worldBytes.length)));
          return out;
        }
        if (a >= img.base && a < img.end) return doc.img.subarray(a - img.base, a - img.base + PAGE);
        throw new Error('page outside');
      };
      e = { m, reference };
      envs.set(di, e);
    }
    const { m, reference } = e;
    const c = doc.cases[ci];
    for (const p of m.dirty) pageView(m, p).set(reference(p));
    m.dirty.clear();
    m.brk = doc.heap_base + doc.worldBytes.length;
    m.sizes = new Map(doc.sizes);
    const expected = new Map();
    const touch = (addr, hx, w) => {
      const b = Buffer.from(hx, 'hex');
      for (let k = 0; k < b.length; k++) {
        const a = addr + k, p = a >>> 12;
        if (!expected.has(p)) expected.set(p, Uint8Array.from(reference(p)));
        expected.get(p)[a & (PAGE - 1)] = b[k];
        if (w) { m.dirty.add(p); pageView(m, p)[a & (PAGE - 1)] = b[k]; }
      }
    };
    for (const [a, hx] of c.writes) touch(a, hx, true);
    for (const [a, hx] of c.changes) touch(a, hx, false);
    for (const p of expected.keys()) m.dirty.add(p);
    const name = `${doc.name}#${ci}`;
    try {
      for (const call of c.calls) {
        const got = PORTS[call.fn](m, call.ecx, call.args);
        if (call.ret !== null && ((call.ret < 0 ? got | 0 : got >>> 0) !== call.ret)) throw new Killed(name);
      }
    } catch (err) {
      if (err instanceof Killed) throw err;
      throw new Killed(name + ' (throws)');
    }
    for (const p of m.dirty) if (Buffer.compare(pageView(m, p), expected.get(p) || reference(p)) !== 0) throw new Killed(name);
  }
}

function runArchives(RT) {
  archiveBytes.forEach((b, k) => {
    let r;
    try { r = RT.roundtrip(b); } catch (e) { throw new Killed(path.relative(ROOT, archives[k]) + ' (throws)'); }
    if (!r.ok || r.warns !== 0) throw new Killed(path.relative(ROOT, archives[k]));
  });
  // the warning: 008dabe4 tests byte +4 alone
  const W = [[[[4, 1]], 1], [[[4, 0x80]], 1], [[[4, 0xff], [3, 0], [5, 0]], 1], [[[3, 1], [5, 1], [4, 0]], 0],
    [[[3, 0xff], [5, 0xff], [4, 0]], 0]];
  W.forEach(([poke, want], k) => {
    let r;
    try { r = RT.roundtrip(archiveBytes[0], false, poke); } catch (e) { throw new Killed('warning probe #' + k + ' (throws)'); }
    if (r.warns !== want) throw new Killed('warning probe #' + k);
  });
}

// the growing buffer past its first size (archives stay under it)
function sinkCheck(CP) {
  const s = new CP.ByteSink();
  const want = [];
  for (let k = 0; want.length < 300000; k++) {
    const n = [1, 2, 4, 8][k % 4];
    const b = Array.from({ length: n }, (_, j) => (k * 7 + j * 13) & 0xff);
    s.write(b);
    want.push(...b);
  }
  const got = s.bytes();
  if (got.length !== want.length || want.some((v, i) => got[i] !== v)) throw new Killed('sink check');
}

const killers = [];
function run(src) {
  override = src;
  try {
    const f = fresh();
    runFixtures(f.PORTS, f.Mem, killers);
    runArchives(f.RT);
    sinkCheck(f.CP);
    return 'alive';
  } catch (e) {
    if (e instanceof Killed) {
      const m = /^(m7-[^#]+)#(\d+)/.exec(e.message);
      if (m) {
        const di = docs.findIndex(d => d.name === m[1]);
        if (di >= 0 && !killers.some(k => k[0] === di && k[1] === +m[2])) killers.unshift([di, +m[2]]);
      }
      return 'killed ' + e.message;
    }
    return 'error ' + String(e && e.message || e).slice(0, 100);
  } finally { override = null; }
}

const OPS = [
  [/ < /g, ' <= '], [/ <= /g, ' < '], [/ > /g, ' >= '], [/ >= /g, ' > '],
  [/ === /g, ' !== '], [/ !== /g, ' === '], [/ && /g, ' || '], [/ \|\| /g, ' && '],
  [/ \+ /g, ' - '], [/ - /g, ' + '],
  [/\b(0x[0-9a-f]+|\d+)\b/g, n => String(Number(n) + 1)],
  [/\b(0x[0-9a-f]+|\d+)\b/g, n => String(Number(n) - 1)],
  [/!/g, ''],
];
const mutants = [];
for (let li = L0 - 1; li < Math.min(L1, lines.length); li++) {
  const full = lines[li];
  if (/^\s*(\/\/|$)/.test(full)) continue;
  const cut = full.indexOf(' //');
  const line = cut >= 0 ? full.slice(0, cut) : full;
  const tail = cut >= 0 ? full.slice(cut) : '';
  OPS.forEach(([re, rep]) => {
    for (const mt of line.matchAll(new RegExp(re.source, 'g'))) {
      if (re.source === '!' && line[mt.index + 1] === '=') continue;
      const repl = typeof rep === 'function' ? rep(mt[0]) : rep;
      const mutated = line.slice(0, mt.index) + repl + line.slice(mt.index + mt[0].length);
      if (mutated !== line) mutants.push({ li, text: mutated + tail, show: `${li + 1}: ${mutated.trim()}` });
    }
  });
}

const base = run(original);
if (base !== 'alive') { console.log('UNMUTATED SOURCE FAILS: ' + base); process.exit(1); }
console.log(`fixtures ${docs.map(d => d.name + ':' + d.cases.length).join(' ')}; archives ${archives.length}; mutants ${mutants.length}`);
const from = Number(opt('--from', 0));
const pick = only !== null ? only.split(',').map(Number) : mutants.map((_, i) => i).filter(i => i >= from);
if (argv.includes('--list')) { pick.forEach(i => console.log('#' + i, mutants[i].show)); process.exit(0); }
const tally = {};
for (const i of pick) {
  const mu = mutants[i];
  const src = lines.slice(); src[mu.li] = mu.text;
  const res = run(src.join('\n'));
  const kind = res.split(' ')[0];
  tally[kind] = (tally[kind] || 0) + 1;
  console.log(`#${i} ${mu.show} => ${res}`);
}
console.log('summary ' + JSON.stringify(tally));
