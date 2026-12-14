// P9-D5: whole-file mutation of src/core/post-match.js (008fc320 and the
// rest of the post-match step), each kill with the case that caught it.
//
//   node tools/match-oracle/d5_mutate.js --frozen FILE [--lines a-b] [--from N --to M] [--ids FILE] [--count]
//   node tools/match-oracle/d5_mutate.js --frozen FILE --only N        (one mutant, in this process)
//   node tools/match-oracle/d5_mutate.js --frozen FILE --run DIR PREFIX (the unmutated copy on every
//        case of DIR/PREFIX*.json, not stopping: failing cases per file, e.g. the reverse control)
//
// FILE is a frozen copy of post-match.js (cp it once before the run): the
// mutants come from it, and every load of src/core/post-match.js compiles
// the mutated copy instead (the working file is never read or changed).
// Each mutant runs in its own node process (--child), so nothing carries
// over between mutants; a hang is "timeout" (unresolved until re-run).
// A mutant is run against, in this order, stopping at the first failure:
//   fixtures  copy/fixtures/match/m5-d5-*.json, then m5-pm1-*.json
//             (loaded one file at a time), replayed as oracle.test.js does
//             (return values and every page the port or the original touched)
//   e2e       postmatch_check.check(dir, 'end') on the eight P3-J1 matches
//             (src/test/post-match.test.js's comparison)
// Printed per mutant: "killed <group>#<case>", "killed e2e:<dir>",
// "alive", "timeout" or "error <message>".
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const Module = require('node:module');
const ROOT = path.resolve(__dirname, '../..');
const SRC = path.join(ROOT, 'src');
const TARGET = path.join(SRC, 'core/post-match.js');
const DIR = path.join(ROOT, 'copy/fixtures/match');
const WHOLE = path.join(ROOT, 'copy/wholejs');
const PAGE = 4096;
const EIGHT = ['222-1051-auto', 'Brescia-20230101-203-auto', 'Roma-50-on', 'liverpool-112-on',
  '111-1507-auto', '111-3-auto', 'Arsenal-2826-auto', 'Juventus-875-auto'];

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const only = opt('--only', null);
const FROZEN = path.resolve(opt('--frozen', ''));
const [L0, L1] = (opt('--lines', '1-100000')).split('-').map(Number);
const FROM = Number(opt('--from', 0)), TO = Number(opt('--to', 1e9));
if (!fs.existsSync(FROZEN) || FROZEN === TARGET) { console.error('--frozen FILE (a copy of post-match.js) is required'); process.exit(2); }

const original = fs.readFileSync(FROZEN, 'utf8');
const lines = original.split('\n');
let override = original;
const comp = Module.prototype._compile;
Module.prototype._compile = function (content, filename) {
  return comp.call(this, filename === TARGET ? override : content, filename);
};

class Killed extends Error {}

let FIXDIR = DIR;
function fixtureFiles() {
  const all = fs.readdirSync(DIR).filter(f => f.endsWith('.json'));
  return [...all.filter(f => f.startsWith('m5-d5-')).sort(), ...all.filter(f => f.startsWith('m5-pm1-')).sort()];
}

function loadDoc(f) {
  const doc = JSON.parse(fs.readFileSync(path.join(FIXDIR, f), 'utf8'));
  doc.name = f.slice(0, -5);
  doc.worldBytes = zlib.gunzipSync(Buffer.from(doc.world, 'base64'));
  const img = new Uint8Array(fs.readFileSync(path.join(DIR, doc.image_file)));
  for (const [a, hx] of doc.image_changes || []) img.set(Buffer.from(hx, 'hex'), a - doc.image_base);
  doc.img = img;
  return doc;
}

// oracle.test.js runGroup, stopping at the first failing case
function runDoc(PORTS, Mem, doc) {
  const pageView = (m, p) => { const s = m.seg(p * PAGE, PAGE); const o = p * PAGE - s.base; return s.bytes.subarray(o, o + PAGE); };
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
  doc.cases.forEach((c, ci) => {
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
  });
  return doc.cases.length;
}

function check() {
  for (const k of Object.keys(require.cache)) if (k.startsWith(SRC) || k.includes('postmatch_check')) delete require.cache[k];
  const { PORTS } = require(path.join(SRC, 'test/ports.js'));
  const { Mem } = require(path.join(SRC, 'core/mem.js'));
  let cases = 0;
  try {
    for (const f of fixtureFiles()) cases += runDoc(PORTS, Mem, loadDoc(f));
  } catch (e) {
    if (e instanceof Killed) return 'killed ' + e.message;
    throw e;
  }
  const { check: pm } = require(path.join(__dirname, 'postmatch_check.js'));
  for (const d of EIGHT) {
    const dir = path.join(WHOLE, d);
    if (!fs.existsSync(path.join(dir, 'state-end.json.gz'))) continue;
    const rep = pm(dir, 'end');
    if (rep.error || rep.full_time_pack_vs_original !== 0 || rep.vs_original_after_post_match !== 0 ||
      (rep.original_after_post_match_vs_save === 0 && rep.vs_save !== 0)) return `killed e2e:${d}`;
  }
  return `alive (${cases} cases)`;
}

function run(src) {
  override = src;
  try { return check(); } catch (e) { return 'killed (throws while loading) ' + String(e && e.message || e).slice(0, 80); }
}

const OPS = [
  [/ < /g, ' <= '], [/ <= /g, ' < '], [/ > /g, ' >= '], [/ >= /g, ' > '],
  [/ === /g, ' !== '], [/ !== /g, ' === '], [/ && /g, ' || '], [/ \|\| /g, ' && '],
  [/ \+ /g, ' - '], [/ - /g, ' + '], [/ \* /g, ' / '], [/ \/ /g, ' * '], [/ % /g, ' * '],
  [/ & /g, ' | '], [/ \| /g, ' & '], [/ << /g, ' >> '], [/ >> /g, ' << '],
  [/\b(0x[0-9a-f]+|\d+)\b/g, n => String(Number(n) + 1)],
  [/\b(0x[0-9a-f]+|\d+)\b/g, n => String(Number(n) - 1)],
  [/!/g, ''], [/\+\+/g, '--'], [/\bcontinue;/g, ';'], [/\bbreak;/g, ';'],
  [/\btrue\b/g, 'false'], [/\bfalse\b/g, 'true'], [/-PW\./g, 'PW.'], [/\(-n,/g, '(n,'],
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
      if (mutated !== line) mutants.push({ li, text: mutated + tail, show: `${li + 1}: ${mutated.trim().slice(0, 140)}` });
    }
  });
}

if (argv.includes('--run')) {
  const i = argv.indexOf('--run');
  FIXDIR = path.resolve(argv[i + 1]);
  const pre = argv[i + 2] || '';
  const { PORTS } = require(path.join(SRC, 'test/ports.js'));
  const { Mem } = require(path.join(SRC, 'core/mem.js'));
  let bad = 0;
  for (const f of fs.readdirSync(FIXDIR).filter(n => n.startsWith(pre) && n.endsWith('.json')).sort()) {
    const doc = loadDoc(f), all = doc.cases, fails = [];
    all.forEach((c, ci) => {
      doc.cases = [c];
      try { runDoc(PORTS, Mem, doc); } catch (e) { if (!(e instanceof Killed)) throw e; fails.push(ci + (e.message.includes('throws') ? '(throws)' : '')); }
    });
    bad += fails.length;
    console.log(`${f}: ${all.length} cases, ${fails.length} fail` + (fails.length ? ': ' + fails.slice(0, 40).join(' ') : ''));
  }
  process.exit(bad ? 1 : 0);
}
if (argv.includes('--show')) { for (const i of opt('--show', '').split(',').map(Number)) console.log(`#${i} ${mutants[i].li + 1}: ${mutants[i].text.trim()}`); process.exit(0); }
if (argv.includes('--count')) { console.log(`mutants ${mutants.length}`); process.exit(0); }
if (argv.includes('--base')) { console.log('unmutated: ' + run(original)); process.exit(0); }
const ids = opt('--ids', null);
const pick = only !== null ? [Number(only)]
  : ids ? fs.readFileSync(ids, 'utf8').split(/\s+/).filter(Boolean).map(Number)
  : mutants.map((_, i) => i).filter(i => i >= FROM && i <= TO);
const tally = {};
const { spawnSync } = require('node:child_process');
for (const i of pick) {
  const mu = mutants[i];
  let res;
  if (only !== null) {
    const src = lines.slice(); src[mu.li] = mu.text;
    res = run(src.join('\n'));
    if (argv.includes('--child')) { process.stdout.write('RESULT ' + res + '\n'); process.exit(0); }
  } else {
    const r = spawnSync(process.execPath, [__filename, '--frozen', FROZEN, '--only', String(i), '--child', '--lines', `${L0}-${L1}`],
      { encoding: 'utf8', timeout: 600000, maxBuffer: 1 << 24 });
    const m = /RESULT (.*)/.exec(r.stdout || '');
    res = m ? m[1] : r.error && r.error.code === 'ETIMEDOUT' ? 'timeout' : 'error ' + String(r.stderr || '').split('\n').filter(Boolean).pop();
  }
  const kind = res.split(' ')[0];
  tally[kind] = (tally[kind] || 0) + 1;
  console.log(`#${i} ${mu.show} => ${res}`);
}
console.log('summary ' + JSON.stringify(tally));
